import React, { useState } from 'react';
import { useApp } from '../../context/AppContext.tsx';

export const SubscriptionsView: React.FC = () => {
  const { plans, activeCompany, updateCompanyPlan, integrations } = useApp();

  return (
    <div className="space-y-6">
      {!integrations.paymentsConfigured && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
          <strong>Billing Provider Configuration Required:</strong> Connect Stripe credentials (`STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`) on the server to process live subscription charges. Plan switches below update tenant quota configuration without recording a payment.
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {plans.map((p) => {
          const isCurrent = activeCompany?.planId === p.id;
          return (
            <div
              key={p.id}
              className={`rounded-lg border p-6 ${
                isCurrent ? 'border-[#0B1F3A] bg-[#0B1F3A] text-white' : 'border-slate-200 bg-white text-[#0F172A]'
              }`}
            >
              <div className={`text-xs font-medium ${isCurrent ? 'text-[#F59E0B]' : 'text-slate-500'}`}>
                {p.audience}
              </div>
              <h3 className="mt-1 text-lg font-bold">{p.name}</h3>
              <div className="mt-3 font-mono text-2xl font-bold tabular-nums">
                ${p.monthlyPriceUsd}<span className="text-xs font-normal opacity-75"> / month</span>
              </div>
              <div className={`mt-4 grid grid-cols-2 gap-1 border-y py-3 font-mono text-xs tabular-nums ${isCurrent ? 'border-white/15' : 'border-slate-200'}`}>
                <div>Employees: {p.maxEmployees}</div>
                <div>Vehicles: {p.maxVehicles}</div>
                <div>Offices: {p.maxOffices}</div>
                <div>Admins: {p.maxAdmins}</div>
                <div className="col-span-2">Runs/month: {p.maxOptimizationsPerMonth}</div>
              </div>
              <ul className="mt-4 space-y-1.5 text-xs">
                {p.features.map((f) => (
                  <li key={f}>· {f}</li>
                ))}
              </ul>
              <button
                disabled={isCurrent}
                onClick={() => activeCompany && updateCompanyPlan(activeCompany.id, p.id)}
                className={`mt-5 w-full rounded-md py-2 text-xs font-semibold cursor-pointer ${
                  isCurrent
                    ? 'bg-[#F59E0B] text-[#0B1F3A] cursor-default'
                    : 'bg-[#0B1F3A] text-white hover:bg-[#122B4E]'
                }`}
              >
                {isCurrent ? 'Active Plan Configuration' : 'Assign Plan'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const SettingsView: React.FC = () => {
  const { activeCompany, offices, updateCompanySettings, integrations } = useApp();
  const [name, setName] = useState(activeCompany?.name || '');
  const [cin, setCin] = useState(activeCompany?.cin || '');
  const [city, setCity] = useState(activeCompany?.city || '');
  const [email, setEmail] = useState(activeCompany?.contactEmail || '');
  const [femaleFirstDropPolicy, setFemaleFirstDropPolicy] = useState<boolean>(
    activeCompany?.settings?.femaleFirstDropPolicy ?? true
  );
  const hqOffice = offices.find((o) => o.id === 'off-mohali-hq') || offices[0];

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompany) return;
    updateCompanySettings(activeCompany.id, {
      name,
      cin: cin.trim(),
      city,
      contactEmail: email,
      settings: {
        maxRideDurationMin: activeCompany.settings?.maxRideDurationMin ?? 90,
        maxDetourRatio: activeCompany.settings?.maxDetourRatio ?? 1.8,
        defaultPickupWindowMin: activeCompany.settings?.defaultPickupWindowMin ?? 30,
        routingProvider: activeCompany.settings?.routingProvider ?? 'osrm',
        emailNotificationsEnabled: activeCompany.settings?.emailNotificationsEnabled ?? true,
        whatsappNotificationsEnabled: activeCompany.settings?.whatsappNotificationsEnabled ?? false,
        currency: activeCompany.settings?.currency ?? 'INR',
        timezone: activeCompany.settings?.timezone ?? 'Asia/Kolkata',
        language: activeCompany.settings?.language,
        femaleFirstDropPolicy,
      },
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <form onSubmit={save} className="rounded-lg border border-slate-200 bg-white p-6 space-y-5 lg:col-span-7">
        <div>
          <h2 className="text-base font-bold text-[#0B1F3A]">Company &amp; Drop Policy Settings</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Official legal details and default routing rules applied to every new roster.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700">Legal Company Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#0B1F3A] focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">CIN (Corporate Identification Number)</label>
            <input
              value={cin}
              onChange={(e) => setCin(e.target.value)}
              placeholder="U52293DL2023PTC414387"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-[#0B1F3A] focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Headquarters City</label>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#0B1F3A] focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700">Transport Desk Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-[#0B1F3A] focus:border-[#1D4ED8] focus:outline-none"
            />
          </div>
        </div>

        {hqOffice && (
          <div className="border-t border-slate-200 pt-4">
            <div className="text-xs font-semibold text-[#0B1F3A]">Primary Office Routing Base</div>
            <p className="mt-1 text-xs text-slate-600">{hqOffice.address}</p>
            <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
              Coordinates: {hqOffice.lat.toFixed(6)}, {hqOffice.lng.toFixed(6)}
              {hqOffice.verifiedDisplayName ? ` · ${hqOffice.verifiedDisplayName}` : ''}
            </div>
          </div>
        )}

        <div className="border-t border-slate-200 pt-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={femaleFirstDropPolicy}
              onChange={(e) => setFemaleFirstDropPolicy(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0B1F3A] focus:ring-[#1D4ED8]"
            />
            <div>
              <div className="text-xs font-semibold text-[#0B1F3A]">
                Enable Female-First, Male-Last Night-Shift Drop Policy (Default)
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 leading-relaxed">
                On drop trips, every vehicle drops female employees before male employees and keeps a male employee as the final stop whenever any male is assigned. Missing gender values are never guessed and remain flagged for admin review.
              </p>
            </div>
          </label>
        </div>

        <button
          type="submit"
          className="rounded-md bg-[#0B1F3A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#162F54] cursor-pointer"
        >
          Save Settings
        </button>
      </form>

      <section className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-5">
        <h2 className="text-base font-bold text-[#0B1F3A]">External Integration Points</h2>
        <p className="mt-1 text-xs text-slate-500">
          Configure server-side secrets in your deployment environment (`.env`).
        </p>
        <dl className="mt-4 space-y-2.5 text-xs">
          {[
            ['Road Routing Matrix', integrations.routingProvider],
            ['Document OCR (PDF / Images)', integrations.ocrConfigured ? 'Configured (server-side)' : 'Setup required (GEMINI_API_KEY)'],
            ['Private Document Storage', 'Tenant-isolated server storage'],
            ['Google Maps API Key', integrations.googleMapsConfigured ? 'Configured' : 'Optional (using OSRM)'],
            ['OR-Tools Microservice', integrations.orToolsConfigured ? 'Connected' : 'Optional (built-in engine active)'],
            ['Stripe Billing', integrations.paymentsConfigured ? 'Configured' : 'Setup required'],
            ['SMTP Email Alerts', integrations.emailConfigured ? 'Configured' : 'In-app feed only'],
            ['WhatsApp Business API', integrations.whatsappConfigured ? 'Configured' : 'Setup required'],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-slate-100 pb-2">
              <dt className="text-slate-500">{k}</dt>
              <dd className="font-medium text-[#0B1F3A] text-right">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
};

export const ProfileView: React.FC = () => {
  const { user, role, activeCompany, signInGoogle, signOutUser, isDemoMode } = useApp();
  return (
    <div className="max-w-xl rounded-lg border border-slate-200 bg-white p-6 space-y-4">
      <h2 className="text-base font-bold text-[#0B1F3A]">Account &amp; Workspace Profile</h2>
      <dl className="space-y-3 text-xs">
        <div className="flex justify-between border-b border-slate-100 pb-2">
          <dt className="text-slate-500">Name</dt>
          <dd className="font-medium text-[#0B1F3A]">{user?.displayName || 'Workspace Explorer'}</dd>
        </div>
        <div className="flex justify-between border-b border-slate-100 pb-2">
          <dt className="text-slate-500">Email</dt>
          <dd className="font-mono text-slate-700">{user?.email || 'Not signed in (Sample mode)'}</dd>
        </div>
        <div className="flex justify-between border-b border-slate-100 pb-2">
          <dt className="text-slate-500">Active Role</dt>
          <dd className="font-medium capitalize text-[#0B1F3A]">{role.replace('_', ' ')}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-500">Company</dt>
          <dd className="text-slate-700">{activeCompany?.name}</dd>
        </div>
      </dl>

      <div className="flex gap-3 pt-2">
        {isDemoMode && (
          <button onClick={signInGoogle} className="rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white cursor-pointer">
            Sign In with Google
          </button>
        )}
        <button onClick={signOutUser} className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-[#0B1F3A] cursor-pointer">
          {user ? 'Sign Out' : 'Return to Landing Page'}
        </button>
      </div>
    </div>
  );
};

export const NotificationsView: React.FC = () => {
  const { notifications, markNotificationRead, markAllNotificationsRead } = useApp();
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-[#0B1F3A]">Notifications</h2>
        <button
          onClick={markAllNotificationsRead}
          className="text-xs font-semibold text-[#D97706] hover:text-[#0B1F3A] cursor-pointer"
        >
          Mark all read
        </button>
      </div>
      <div className="mt-4 divide-y divide-slate-100">
        {notifications.map((n) => (
          <div key={n.id} className={`flex items-start justify-between gap-4 py-3 ${n.read ? 'opacity-65' : ''}`}>
            <div>
              <div className="text-xs font-bold text-[#0B1F3A]">
                {n.title} · <span className="font-normal capitalize text-slate-500">{n.category}</span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">{n.message}</p>
              <div className="mt-1 font-mono text-[11px] text-slate-400">
                {new Date(n.createdAt).toLocaleString()}
              </div>
            </div>
            {!n.read && (
              <button
                onClick={() => markNotificationRead(n.id)}
                className="shrink-0 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-[#0B1F3A] cursor-pointer"
              >
                Mark read
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export const AuditLogsView: React.FC = () => {
  const { auditLogs } = useApp();
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
          <tr>
            <th className="px-4 py-3 font-medium">Timestamp</th>
            <th className="py-3 pr-4 font-medium">Actor</th>
            <th className="py-3 pr-4 font-medium">Action</th>
            <th className="py-3 pr-4 font-medium">Target</th>
            <th className="px-4 py-3 font-medium">Details</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {auditLogs.map((a) => (
            <tr key={a.id}>
              <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-slate-500">
                {new Date(a.createdAt).toLocaleString()}
              </td>
              <td className="py-3 pr-4 font-mono text-[11px] text-slate-700">{a.actorEmail}</td>
              <td className="py-3 pr-4 font-mono font-semibold text-[#0B1F3A]">{a.action}</td>
              <td className="py-3 pr-4 text-slate-700">{a.target}</td>
              <td className="px-4 py-3 text-slate-600">{a.details || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
