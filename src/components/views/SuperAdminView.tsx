import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';

export const SuperAdminView: React.FC = () => {
  const {
    companies,
    plans,
    supportRequests,
    registerCompany,
    updateCompanyStatus,
    updateCompanyPlan,
    resolveSupportRequest,
    setActiveCompanyId,
    setView,
    integrations,
  } = useApp();

  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [city, setCity] = useState('Mohali');
  const [country, setCountry] = useState('India');
  const [contactEmail, setContactEmail] = useState('');
  const [planId, setPlanId] = useState('starter');

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !contactEmail.trim()) return;
    registerCompany({
      name: name.trim(),
      city: city.trim(),
      country: country.trim(),
      contactEmail: contactEmail.trim(),
      planId,
      status: 'active',
    });
    setName('');
    setContactEmail('');
    setShowAdd(false);
  };

  const activeCount = companies.filter((c) => c.status === 'active').length;
  const totalOptRuns = companies.reduce((s, c) => s + c.optimizationsUsed, 0);
  const planPriceMap = new Map(plans.map((p) => [p.id, p.monthlyPriceUsd]));
  const projectedMrr = companies
    .filter((c) => c.status === 'active')
    .reduce((s, c) => s + (planPriceMap.get(c.planId) || 0), 0);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Registered Companies</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">
            {companies.length}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">{activeCount} active</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Plan MRR (Configured)</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">
            ${projectedMrr.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            {integrations.paymentsConfigured ? 'Live billing' : 'Payment gateway not linked'}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Optimization Jobs</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">
            {totalOptRuns}
          </div>
          <div className="mt-1 text-xs text-slate-600">Cumulative this cycle</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Open Support Tickets</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">
            {supportRequests.filter((r) => r.status !== 'resolved').length}
          </div>
          <div className="mt-1 text-xs text-slate-600">Tenant requests</div>
        </div>
      </div>

      {/* Tenant Directory */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0B1F3A]">Tenant Companies</h2>
            <p className="text-xs text-slate-500">Approve, suspend, switch plan, or inspect tenant workspaces.</p>
          </div>
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Register Company
          </button>
        </div>

        {showAdd && (
          <form onSubmit={handleRegister} className="mt-5 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-[#F4F6F9] p-4 sm:grid-cols-2 lg:grid-cols-5">
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Company Name"
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0B1F3A] focus:outline-none"
            />
            <input
              required
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="Admin Email"
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0B1F3A] focus:outline-none"
            />
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Primary City"
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0B1F3A] focus:outline-none"
            />
            <select
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0B1F3A] focus:outline-none"
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="rounded-md bg-[#F59E0B] px-4 py-2 text-xs font-bold text-[#0B1F3A] hover:bg-[#D97706] hover:text-white cursor-pointer"
            >
              Create Tenant
            </button>
          </form>
        )}

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2.5 pr-4 font-medium">Company</th>
                <th className="py-2.5 pr-4 font-medium">Location</th>
                <th className="py-2.5 pr-4 font-medium">Plan</th>
                <th className="py-2.5 pr-4 font-medium">Status</th>
                <th className="py-2.5 pr-4 text-right font-medium">Runs</th>
                <th className="py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {companies.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="py-3 pr-4">
                    <div className="font-semibold text-[#0B1F3A]">{c.name}</div>
                    <div className="text-[11px] text-slate-500">{c.contactEmail}</div>
                  </td>
                  <td className="py-3 pr-4 text-slate-700">
                    {c.city}, {c.country}
                  </td>
                  <td className="py-3 pr-4">
                    <select
                      value={c.planId}
                      onChange={(e) => updateCompanyPlan(c.id, e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 pr-4 font-medium text-slate-700 capitalize">{c.status}</td>
                  <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-700">
                    {c.optimizationsUsed}
                  </td>
                  <td className="py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      {c.status !== 'active' && (
                        <button
                          onClick={() => updateCompanyStatus(c.id, 'active')}
                          className="rounded border border-emerald-600 px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                        >
                          Approve
                        </button>
                      )}
                      {c.status === 'active' && (
                        <button
                          onClick={() => updateCompanyStatus(c.id, 'suspended')}
                          className="rounded border border-red-300 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          Suspend
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setActiveCompanyId(c.id);
                          setView('dashboard');
                        }}
                        className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
                      >
                        Inspect
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Support Queue */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-base font-bold text-[#0B1F3A]">Tenant Support Requests</h2>
        <div className="mt-4 divide-y divide-slate-100">
          {supportRequests.map((req) => (
            <div key={req.id} className="flex flex-wrap items-center justify-between gap-4 py-3">
              <div>
                <div className="text-xs font-semibold text-[#0B1F3A]">
                  {req.companyName} · Priority: {req.priority} · Status: {req.status}
                </div>
                <div className="mt-1 text-xs text-slate-600">{req.subject}</div>
              </div>
              {req.status !== 'resolved' && (
                <button
                  onClick={() => resolveSupportRequest(req.id)}
                  className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
                >
                  Mark Resolved
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
