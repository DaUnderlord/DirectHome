import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'crypto'
import { estimatorPriceFor, isEstimatorPaywallEnabled } from './estimatorPricing.js'
import { linkLeadToProject, normalizeLead, upsertLead } from './estimatorLeads.js'

const COMPLIMENTARY_TX_REF = 'complimentary-full-access'

function env(name) {
  return String(process.env[name] || '').trim()
}

function supabaseUrl() {
  return env('SUPABASE_URL') || env('VITE_SUPABASE_URL')
}

function supabaseAnonKey() {
  return env('SUPABASE_ANON_KEY') || env('VITE_SUPABASE_ANON_KEY')
}

function supabaseServiceKey() {
  return env('SUPABASE_SERVICE_ROLE_KEY')
}

function bearerToken(authHeader) {
  return String(authHeader || '').replace(/^Bearer\s+/i, '').trim()
}

function serviceClient() {
  const url = supabaseUrl()
  const key = supabaseServiceKey()
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

function authedClient(authHeader) {
  const url = supabaseUrl()
  const anon = supabaseAnonKey()
  const token = bearerToken(authHeader)
  if (!url || !anon || !token) return null
  return createClient(url, anon, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value || '')
  )
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase()
}

function buildProjectTitle(specs) {
  const type = specs?.buildingType || 'build'
  const isCommercial = type === 'commercial'
  const beds = specs?.numberOfBedrooms
  const rooms = specs?.commercial?.numberOfRooms
  const city = specs?.location?.city || specs?.location?.state || 'Nigeria'
  const sqm = specs?.totalSquareMeters
  const parts = []
  if (isCommercial && rooms) parts.push(`${rooms}-room`)
  else if (!isCommercial && beds) parts.push(`${beds}-bed`)
  parts.push(String(type).replace(/_/g, ' '))
  if (sqm) parts.push(`${sqm} sqm`)
  parts.push(city)
  return parts.join(' · ').slice(0, 200)
}

function publicSpecs(specs) {
  if (!specs || typeof specs !== 'object') return {}
  return {
    buildingType: specs.buildingType || null,
    numberOfBedrooms: specs.numberOfBedrooms ?? null,
    numberOfBathrooms: specs.numberOfBathrooms ?? null,
    numberOfFloors: specs.numberOfFloors ?? null,
    totalSquareMeters: specs.totalSquareMeters ?? null,
    finishingQuality: specs.finishingQuality || null,
    commercial: specs.commercial
      ? {
          numberOfRooms: specs.commercial.numberOfRooms ?? null,
          wallHeight: specs.commercial.wallHeight ?? null,
        }
      : undefined,
    location: {
      city: specs.location?.city || null,
      state: specs.location?.state || null,
    },
  }
}

function hasEstimateTotals(estimate) {
  return estimate && typeof estimate === 'object' && Number(estimate.grandTotal) > 0
}

function toClientProject(row, { includeEstimate }) {
  const project = {
    id: row.id,
    title: row.title,
    status: row.status,
    created_at: row.created_at,
    paid_at: row.paid_at || null,
    preview_granted: Boolean(row.preview_granted),
    price: estimatorPriceFor(row.specs?.buildingType),
    // Freemium: while the paywall is off, the on-screen estimate is free. The PDF still needs status 'paid'.
    free_access: !isEstimatorPaywallEnabled(),
    specs: includeEstimate ? row.specs : publicSpecs(row.specs),
  }
  if (includeEstimate && hasEstimateTotals(row.estimate)) {
    project.estimate = row.estimate
  }
  return project
}

function previewCookieUsed(cookieHeader) {
  return /(?:^|;\s*)dh-estimator-free-preview=1(?:;|$)/.test(String(cookieHeader || ''))
}

export const PREVIEW_SET_COOKIE = 'dh-estimator-free-preview=1; Path=/; Max-Age=31536000; SameSite=Lax'

async function sessionUser(authHeader) {
  const authed = authedClient(authHeader)
  if (!authed) return null
  const { data, error } = await authed.auth.getUser()
  if (error || !data?.user?.id) return null
  return data.user
}

// Accounts granted complimentary estimator access (profiles.estimator_full_access).
// Only the service role / SQL editor can set this flag; see the profile privilege trigger.
async function hasEstimatorFullAccess(supabase, userId) {
  if (!supabase || !isUuid(userId)) return false
  const { data, error } = await supabase
    .from('profiles')
    .select('estimator_full_access')
    .eq('id', userId)
    .maybeSingle()
  if (error) {
    if (!/estimator_full_access/i.test(error.message || '')) {
      console.warn('DirectHome: full-access lookup failed', error.message)
    }
    return false
  }
  return Boolean(data?.estimator_full_access)
}

function complimentaryPaidPatch() {
  const now = new Date().toISOString()
  return { status: 'paid', paid_at: now, updated_at: now, tx_ref: COMPLIMENTARY_TX_REF }
}

export async function getConstructionProjectPrice(projectId) {
  if (!isUuid(projectId)) return { ok: false, error: 'Invalid project id.' }
  const supabase = serviceClient()
  if (!supabase) return { ok: false, error: 'Database is not configured.' }
  const { data, error } = await supabase
    .from('construction_projects')
    .select('specs')
    .eq('id', projectId)
    .maybeSingle()
  if (error || !data) return { ok: false, error: 'Project not found.' }
  return { ok: true, price: estimatorPriceFor(data.specs?.buildingType) }
}

export async function createConstructionProject({
  title,
  specs,
  authToken,
  claimFreePreview,
  cookies,
  lead,
}) {
  const supabase = serviceClient()
  if (!supabase) {
    return { ok: false, status: 503, error: 'Database is not configured.' }
  }
  if (!specs) {
    return { ok: false, status: 400, error: 'Missing project data.' }
  }

  const user = await sessionUser(authToken)
  const cookieUsed = previewCookieUsed(cookies)
  // First unpaid preview is per device (cookie), not per account — so a signed-in
  // user on a fresh phone still sees the on-screen estimate before paying.
  const previewGranted = !cookieUsed

  console.info('DirectHome: create project preview grant', {
    signedIn: Boolean(user?.id),
    claimFreePreview: Boolean(claimFreePreview),
    cookieUsed,
    previewGranted,
  })

  const fullAccess = await hasEstimatorFullAccess(supabase, user?.id)

  // Freemium: anonymous users leave their details (a lead) before seeing results.
  const freeMode = !isEstimatorPaywallEnabled()
  let savedLead = null
  if (lead || (freeMode && !user)) {
    const normalized = normalizeLead(lead)
    if (!normalized.ok) {
      if (freeMode && !user) {
        return { ok: false, status: 400, code: 'lead_required', error: normalized.error }
      }
    } else {
      const upserted = await upsertLead(supabase, normalized.lead, { userId: user?.id, specs })
      if (!upserted.ok && freeMode && !user) {
        return { ok: false, status: 500, error: upserted.error }
      }
      if (upserted.ok) savedLead = { id: upserted.id, email: normalized.lead.email }
    }
  }

  const accessToken = randomUUID()
  const row = {
    title: String(title || buildProjectTitle(specs)).slice(0, 200),
    specs,
    estimate: {},
    status: 'awaiting_payment',
    user_id: user?.id || null,
    guest_email: normalizeEmail(user?.email) || savedLead?.email || null,
    access_token: accessToken,
    preview_granted: previewGranted,
    ...(fullAccess ? complimentaryPaidPatch() : {}),
  }

  const { data, error } = await supabase
    .from('construction_projects')
    .insert(row)
    .select('id, title, status, created_at, preview_granted')
    .single()

  if (error) {
    if (/preview_granted/i.test(error.message || '')) {
      delete row.preview_granted
      const retry = await supabase
        .from('construction_projects')
        .insert(row)
        .select('id, title, status, created_at')
        .single()
      if (!retry.error && retry.data) {
        await linkLeadToProject(supabase, savedLead?.id, retry.data.id)
        return {
          ok: true,
          project: {
            ...retry.data,
            preview_granted: previewGranted,
            free_access: freeMode,
            accessToken,
          },
        }
      }
    }
    console.warn('DirectHome: could not create construction project', error.message)
    return { ok: false, status: 500, error: 'Could not save project.' }
  }

  await linkLeadToProject(supabase, savedLead?.id, data.id)

  return {
    ok: true,
    project: {
      ...data,
      preview_granted: previewGranted || Boolean(data.preview_granted),
      free_access: freeMode,
      accessToken,
    },
  }
}

export async function getConstructionProject({ projectId, authToken, accessToken, cookies }) {
  if (!isUuid(projectId)) {
    return { ok: false, status: 400, error: 'Invalid project id.' }
  }

  const supabase = serviceClient()
  if (!supabase) {
    return { ok: false, status: 503, error: 'Database is not configured.' }
  }

  let { data, error } = await supabase
    .from('construction_projects')
    .select(
      'id, title, status, created_at, paid_at, specs, estimate, user_id, access_token, preview_granted'
    )
    .eq('id', projectId)
    .maybeSingle()

  if (error && /preview_granted/i.test(error.message || '')) {
    const retry = await supabase
      .from('construction_projects')
      .select('id, title, status, created_at, paid_at, specs, estimate, user_id, access_token')
      .eq('id', projectId)
      .maybeSingle()
    data = retry.data
    error = retry.error
  }

  if (error || !data) {
    return { ok: false, status: 404, error: 'Project not found.' }
  }

  let allowed = false
  const owner = await sessionUser(authToken)

  if (isUuid(accessToken) && data.access_token === accessToken) {
    allowed = true
  }

  if (!allowed && owner?.id && data.user_id === owner.id) {
    allowed = true
  }

  if (!allowed) {
    return { ok: false, status: 403, error: 'You do not have access to this project.' }
  }

  const isOwner = Boolean(owner?.id && data.user_id === owner.id)
  if (data.status !== 'paid' && isOwner && (await hasEstimatorFullAccess(supabase, owner.id))) {
    const patch = complimentaryPaidPatch()
    const { error: unlockError } = await supabase
      .from('construction_projects')
      .update(patch)
      .eq('id', data.id)
    if (!unlockError) {
      data.status = patch.status
      data.paid_at = patch.paid_at
    }
  }

  const hasProjectAccessToken = isUuid(accessToken) && data.access_token === accessToken
  const canGrantPreview =
    data.status !== 'paid' &&
    !data.preview_granted &&
    !previewCookieUsed(cookies) &&
    (hasProjectAccessToken || Boolean(owner?.id && data.user_id === owner.id))

  if (canGrantPreview) {
    const { error: grantError } = await supabase
      .from('construction_projects')
      .update({ preview_granted: true, updated_at: new Date().toISOString() })
      .eq('id', data.id)

    if (!grantError || /preview_granted/i.test(grantError.message || '')) {
      data.preview_granted = true
    }
  }

  const paid = data.status === 'paid'
  const previewGranted = Boolean(data.preview_granted)
  const freeMode = !isEstimatorPaywallEnabled()
  return {
    ok: true,
    setPreviewCookie: previewGranted && !paid && !freeMode,
    project: toClientProject(data, { includeEstimate: paid || previewGranted || freeMode }),
  }
}

export async function markConstructionProjectPaid({
  projectId,
  txRef,
  flutterwaveTransactionId,
  userId,
  guestEmail,
}) {
  if (!isUuid(projectId)) {
    return { ok: false, error: 'Invalid project id.' }
  }

  const supabase = serviceClient()
  if (!supabase) {
    return { ok: false, error: 'Database is not configured.' }
  }

  const { data: existing, error: fetchError } = await supabase
    .from('construction_projects')
    .select('id, status, user_id, guest_email, specs')
    .eq('id', projectId)
    .maybeSingle()

  if (fetchError || !existing) {
    return { ok: false, error: 'Project not found.' }
  }

  if (existing.status === 'paid') {
    return { ok: true, alreadyPaid: true }
  }

  const patch = {
    status: 'paid',
    paid_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    tx_ref: txRef || null,
    flutterwave_transaction_id: flutterwaveTransactionId || null,
  }

  if (isUuid(userId) && !existing.user_id) {
    patch.user_id = userId
  }

  const email = normalizeEmail(guestEmail)
  if (email && !existing.guest_email) {
    patch.guest_email = email
  }

  const { error } = await supabase.from('construction_projects').update(patch).eq('id', projectId)

  if (error) {
    console.warn('DirectHome: could not mark project paid', error.message)
    return { ok: false, error: 'Could not unlock project.' }
  }

  return { ok: true }
}

export async function listConstructionProjects({ authToken }) {
  const user = await sessionUser(authToken)
  if (!user?.id) {
    return { ok: false, status: 401, error: 'Sign in required.' }
  }

  const supabase = serviceClient()
  if (!supabase) {
    return { ok: false, status: 503, error: 'Database is not configured.' }
  }

  const { data, error } = await supabase
    .from('construction_projects')
    .select('id, title, status, created_at, paid_at, specs, estimate, preview_granted')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })

  if (error) {
    console.warn('DirectHome: list construction projects failed', error.message)
    return { ok: false, status: 500, error: 'Could not load projects.' }
  }

  return {
    ok: true,
    projects: (data || []).map((row) =>
      toClientProject(row, {
        includeEstimate:
          row.status === 'paid' || row.preview_granted || !isEstimatorPaywallEnabled(),
      })
    ),
  }
}

export { buildProjectTitle }

export async function claimGuestConstructionProjects({ authToken }) {
  const user = await sessionUser(authToken)
  if (!user?.email) {
    return { ok: false, status: 401, error: 'Sign in required.' }
  }

  const supabase = serviceClient()
  if (!supabase) {
    return { ok: false, status: 503, error: 'Database is not configured.' }
  }

  const email = normalizeEmail(user.email)
  const { data, error } = await supabase
    .from('construction_projects')
    .update({
      user_id: user.id,
      updated_at: new Date().toISOString(),
    })
    .is('user_id', null)
    .eq('guest_email', email)
    .select('id')

  if (error) {
    console.warn('DirectHome: claim guest projects failed', error.message)
    return { ok: false, status: 500, error: 'Could not claim projects.' }
  }

  return { ok: true, claimed: data?.length || 0 }
}
