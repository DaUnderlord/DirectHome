import { supabase } from '../lib/supabase';

export interface AdminSummary {
  users: { total: number; thisMonth: number; owners: number; seekers: number };
  estimates: { total: number; thisMonth: number };
  leads: { total: number; consented: number; thisWeek: number };
  pdfSales: { total: number; thisMonth: number; revenueTotal: number; revenueThisMonth: number };
  recentLeads: {
    full_name: string;
    email: string;
    persona: string | null;
    state: string | null;
    last_building_type: string | null;
    created_at: string;
    marketing_consent: boolean;
  }[];
  recentPayments: {
    amount: number;
    created_at: string;
    customer_email: string;
    customer_name: string | null;
    tool_id: string;
  }[];
}

export interface AdminUserRecord {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  role: string;
  account_status: string | null;
  estimator_full_access: boolean | null;
  created_at: string;
}

async function adminGet<T>(view: 'summary' | 'users'): Promise<{ ok: boolean; data?: T; error?: string }> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  const response = await fetch(`/api/admin?view=${view}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  const payload = (await response.json().catch(() => null)) as
    | ({ ok?: boolean; error?: string } & Record<string, unknown>)
    | null;
  if (!response.ok || !payload?.ok) {
    return { ok: false, error: payload?.error || 'Could not load admin data.' };
  }
  return { ok: true, data: (view === 'users' ? payload.users : payload.summary) as T };
}

export const fetchAdminSummary = () => adminGet<AdminSummary>('summary');
export const fetchAdminUsers = () => adminGet<AdminUserRecord[]>('users');
