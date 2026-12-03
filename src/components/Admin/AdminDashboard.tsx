import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IconAddressBook,
  IconCalculator,
  IconCurrencyNaira,
  IconRefresh,
  IconUsers,
} from '@tabler/icons-react';
import { fetchAdminSummary, type AdminSummary } from '../../services/adminOverviewService';
import { BUILDING_LABELS } from '../Tools/estimatorCopy';
import { PERSONA_OPTIONS } from '../Tools/LeadCaptureForm';
import type { BuildingType } from '../../types/construction';

const PERSONA_LABELS: Record<string, string> = Object.fromEntries(
  PERSONA_OPTIONS.map((option) => [option.value, option.label])
);

function naira(amount: number) {
  return `₦${Math.round(amount || 0).toLocaleString('en-NG')}`;
}

function shortDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
}

/** Admin overview: real numbers from the database (users, estimates, leads, PDF sales). */
const AdminDashboard: React.FC = () => {
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    setError(null);
    const result = await fetchAdminSummary();
    if (result.ok && result.data) setSummary(result.data);
    else setError(result.error || 'Could not load the dashboard.');
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const cards = summary
    ? [
        {
          title: 'Registered users',
          value: summary.users.total.toLocaleString('en-NG'),
          subtitle: `${summary.users.thisMonth} this month · ${summary.users.owners} owners · ${summary.users.seekers} seekers`,
          icon: IconUsers,
          to: '/admin/users',
        },
        {
          title: 'Estimates run',
          value: summary.estimates.total.toLocaleString('en-NG'),
          subtitle: `${summary.estimates.thisMonth} this month`,
          icon: IconCalculator,
        },
        {
          title: 'Estimator leads',
          value: summary.leads.total.toLocaleString('en-NG'),
          subtitle: `${summary.leads.thisWeek} this week · ${summary.leads.consented} opted in to marketing`,
          icon: IconAddressBook,
          to: '/admin/leads',
        },
        {
          title: 'PDF sales',
          value: naira(summary.pdfSales.revenueTotal),
          subtitle: `${summary.pdfSales.total} sold · ${naira(summary.pdfSales.revenueThisMonth)} this month`,
          icon: IconCurrencyNaira,
          to: '/admin/payments',
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Overview</h1>
          <p className="text-sm text-gray-500 mt-1">Live numbers from DirectHome.</p>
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

      {error && (
        <div className="p-4 rounded-md bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
      )}

      {loading && !summary ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white p-6 rounded-lg border border-gray-200 animate-pulse">
              <div className="h-4 bg-gray-200 rounded w-1/2 mb-3" />
              <div className="h-8 bg-gray-200 rounded w-1/3 mb-2" />
              <div className="h-3 bg-gray-200 rounded w-3/4" />
            </div>
          ))}
        </div>
      ) : (
        summary && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {cards.map((card) => {
                const Icon = card.icon;
                const body = (
                  <div className="bg-white p-5 rounded-lg border border-gray-200 h-full hover:border-emerald-600 transition-colors">
                    <div className="flex items-center justify-between">
                      <p className="text-sm text-gray-500">{card.title}</p>
                      <Icon size={20} className="text-emerald-700" />
                    </div>
                    <p className="mt-2 text-2xl font-semibold text-gray-900">{card.value}</p>
                    <p className="mt-1 text-xs text-gray-500">{card.subtitle}</p>
                  </div>
                );
                return card.to ? (
                  <Link key={card.title} to={card.to} className="block">
                    {body}
                  </Link>
                ) : (
                  <div key={card.title}>{body}</div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-white rounded-lg border border-gray-200">
                <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                  <h2 className="font-semibold text-gray-900">Latest leads</h2>
                  <Link to="/admin/leads" className="text-sm text-emerald-700 hover:underline">
                    View all
                  </Link>
                </div>
                <ul className="divide-y divide-gray-100">
                  {summary.recentLeads.length === 0 && (
                    <li className="px-5 py-6 text-sm text-gray-500">No leads yet.</li>
                  )}
                  {summary.recentLeads.map((lead) => (
                    <li key={`${lead.email}-${lead.created_at}`} className="px-5 py-3 text-sm">
                      <div className="flex justify-between gap-3">
                        <span className="font-medium text-gray-900">{lead.full_name}</span>
                        <span className="text-gray-400 whitespace-nowrap">{shortDate(lead.created_at)}</span>
                      </div>
                      <div className="text-gray-500">
                        {lead.email}
                        {lead.persona ? ` · ${PERSONA_LABELS[lead.persona] || lead.persona}` : ''}
                        {lead.last_building_type
                          ? ` · ${BUILDING_LABELS[lead.last_building_type as BuildingType] || lead.last_building_type}`
                          : ''}
                        {lead.state ? ` · ${lead.state}` : ''}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="bg-white rounded-lg border border-gray-200">
                <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                  <h2 className="font-semibold text-gray-900">Latest PDF sales</h2>
                  <Link to="/admin/payments" className="text-sm text-emerald-700 hover:underline">
                    View all
                  </Link>
                </div>
                <ul className="divide-y divide-gray-100">
                  {summary.recentPayments.length === 0 && (
                    <li className="px-5 py-6 text-sm text-gray-500">No PDF sales yet.</li>
                  )}
                  {summary.recentPayments.map((payment) => (
                    <li key={`${payment.customer_email}-${payment.created_at}`} className="px-5 py-3 text-sm flex justify-between gap-3">
                      <span>
                        <span className="font-medium text-gray-900">
                          {payment.customer_name || payment.customer_email}
                        </span>
                        <span className="block text-gray-500">{shortDate(payment.created_at)}</span>
                      </span>
                      <span className="font-semibold text-gray-900">{naira(payment.amount)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        )
      )}
    </div>
  );
};

export default AdminDashboard;
