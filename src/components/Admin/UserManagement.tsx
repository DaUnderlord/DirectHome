import React, { useEffect, useMemo, useState } from 'react';
import { IconRefresh, IconSearch } from '@tabler/icons-react';
import { fetchAdminUsers, type AdminUserRecord } from '../../services/adminOverviewService';

const ROLE_LABELS: Record<string, string> = {
  homeowner: 'Home owner',
  homeseeker: 'Home seeker',
  admin: 'Admin',
};

function joined(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('en-NG', { dateStyle: 'medium' });
}

/** Registered accounts (from profiles), newest first. */
const UserManagement: React.FC = () => {
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('all');

  const load = async () => {
    setLoading(true);
    setError(null);
    const result = await fetchAdminUsers();
    if (result.ok) setUsers(result.data || []);
    else setError(result.error || 'Could not load users.');
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((user) => {
      if (role !== 'all' && user.role !== role) return false;
      if (!q) return true;
      return [user.first_name, user.last_name, user.email, user.phone]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q));
    });
  }, [users, query, role]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Users</h1>
          <p className="text-sm text-gray-500 mt-1">
            {users.length.toLocaleString('en-NG')} registered accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 border border-gray-300 rounded-md text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          <IconRefresh size={16} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <IconSearch size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email, phone…"
            className="w-full pl-10 pr-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
          />
        </div>
        <select value={role} onChange={(e) => setRole(e.target.value)} className="px-3 py-2 border border-gray-300 rounded-md text-sm">
          <option value="all">All roles</option>
          <option value="homeowner">Home owners</option>
          <option value="homeseeker">Home seekers</option>
          <option value="admin">Admins</option>
        </select>
      </div>

      {error && (
        <div className="p-4 rounded-md bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
      )}

      <div className="bg-white border border-gray-200 rounded-lg overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50">
            <tr>
              {['Name', 'Email', 'Phone', 'Role', 'Status', 'Joined'].map((h) => (
                <th key={h} className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wide">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.map((user) => (
              <tr key={user.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-medium text-gray-900 whitespace-nowrap">
                  {[user.first_name, user.last_name].filter(Boolean).join(' ') || '—'}
                  {user.estimator_full_access && (
                    <span className="ml-2 text-[10px] uppercase tracking-wide text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      Full access
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-gray-700">{user.email || '—'}</td>
                <td className="px-4 py-3 text-gray-700">{user.phone || '—'}</td>
                <td className="px-4 py-3 text-gray-700">{ROLE_LABELS[user.role] || user.role}</td>
                <td className="px-4 py-3 text-gray-700 capitalize">{user.account_status || 'active'}</td>
                <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{joined(user.created_at)}</td>
              </tr>
            ))}
            {!loading && filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-gray-500">
                  {users.length === 0 ? 'No users yet.' : 'No users match your search.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default UserManagement;
