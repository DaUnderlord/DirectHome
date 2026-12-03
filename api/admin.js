import { getAdminData } from '../server/adminOverview.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method not allowed' })
    return
  }

  try {
    const url = new URL(req.url || '/', 'http://localhost')
    const view = url.searchParams.get('view') || 'summary'
    const result = await getAdminData(req.headers.authorization || req.headers.Authorization, view)
    res.setHeader('Cache-Control', 'no-store')
    res.status(result.status || (result.ok ? 200 : 400)).json(result)
  } catch {
    res.status(500).json({ ok: false, error: 'Could not load admin data.' })
  }
}
