import { createClient } from '@supabase/supabase-js'
import { requireAdmin } from './flutterwavePayments.js'

function env(name) {
  return String(process.env[name] || '').trim()
}

function serviceClient() {
  const url = env('SUPABASE_URL') || env('VITE_SUPABASE_URL')
  const key = env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false } })
}

function startOfMonthIso() {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
}

function daysAgoIso(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
}

/** Count rows; returns 0 (not an error) if a table is missing, so one gap never blanks the page. */
async function count(supabase, table, apply = (q) => q) {
  const { count: n, error } = await apply(supabase.from(table).select('id', { count: 'exact', head: true }))
  if (error) {
    console.warn(`DirectHome admin: count ${table} failed`, error.message)
    return 0
  }
  return n || 0
}

async function summary(supabase) {
  const month = startOfMonthIso()
  const week = daysAgoIso(7)

  const [
    usersTotal,
    usersThisMonth,
    owners,
    seekers,
    estimatesTotal,
    estimatesThisMonth,
    leadsTotal,
    leadsConsented,
    leadsThisWeek,
  ] = await Promise.all([
    count(supabase, 'profiles'),
    count(supabase, 'profiles', (q) => q.gte('created_at', month)),
    count(supabase, 'profiles', (q) => q.eq('role', 'homeowner')),
    count(supabase, 'profiles', (q) => q.eq('role', 'homeseeker')),
    count(supabase, 'construction_projects'),
    count(supabase, 'construction_projects', (q) => q.gte('created_at', month)),
    count(supabase, 'estimator_leads'),
    count(supabase, 'estimator_leads', (q) => q.eq('marketing_consent', true)),
    count(supabase, 'estimator_leads', (q) => q.gte('created_at', week)),
  ])

  const { data: paymentRows, error: paymentError } = await supabase
    .from('tool_payments')
    .select('amount, status, created_at, customer_email, customer_name, tool_id')
    .order('created_at', { ascending: false })
    .limit(5000)
  if (paymentError) console.warn('DirectHome admin: payments failed', paymentError.message)
  const payments = (paymentRows || []).filter((p) => p.status === 'completed')
  const revenueTotal = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0)
  const monthPayments = payments.filter((p) => p.created_at >= month)
  const revenueThisMonth = monthPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0)

  const { data: recentLeads } = await supabase
    .from('estimator_leads')
    .select('full_name, email, persona, state, last_building_type, created_at, marketing_consent')
    .order('created_at', { ascending: false })
    .limit(6)

  return {
    users: { total: usersTotal, thisMonth: usersThisMonth, owners, seekers },
    estimates: { total: estimatesTotal, thisMonth: estimatesThisMonth },
    leads: { total: leadsTotal, consented: leadsConsented, thisWeek: leadsThisWeek },
    pdfSales: {
      total: payments.length,
      thisMonth: monthPayments.length,
      revenueTotal,
      revenueThisMonth,
    },
    recentLeads: recentLeads || [],
    recentPayments: payments.slice(0, 6),
  }
}

async function users(supabase) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, first_name, last_name, phone, role, account_status, estimator_full_access, created_at')
    .order('created_at', { ascending: false })
    .limit(5000)
  if (error) {
    console.warn('DirectHome admin: users failed', error.message)
    return null
  }
  return data || []
}

/** Admin-only data for the admin area. view: 'summary' (default) or 'users'. */
export async function getAdminData(authHeader, view = 'summary') {
  const access = await requireAdmin(authHeader)
  if (!access.ok) return access

  const supabase = serviceClient()
  if (!supabase) {
    return { ok: false, status: 503, error: 'Database is not configured (SUPABASE_SERVICE_ROLE_KEY).' }
  }

  if (view === 'users') {
    const list = await users(supabase)
    if (!list) return { ok: false, status: 500, error: 'Could not load users.' }
    return { ok: true, users: list }
  }

  return { ok: true, summary: await summary(supabase) }
}
