import React, { useEffect, useMemo, useState } from 'react';
import { Bell, Search } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import type { CabSelectionMode } from '../../lib/types.ts';
import { EmptyState } from '../ui/Primitives.tsx';

export const SubscriptionsView: React.FC = () => {
  const { plans, activeCompany, updateCompanyPlan, integrations } = useApp();

  return (
    <div className="space-y-6">
      {!integrations.paymentsConfigured && (
        <div className="rounded-lg border border-[#D99A20]/30 bg-[#FDF6E7] p-4 text-xs text-[#6E4905]">
          <strong>Billing Provider Configuration Required:</strong> Connect server-side Stripe credentials to process live subscription charges. Plan switches below update tenant quota configuration only.
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {plans.map((p) => {
          const isCurrent = activeCompany?.planId === p.id;
          return (
            <div
              key={p.id}
              className={`rounded-lg border p-6 ${
                isCurrent
                  ? 'border-[#17243A] bg-[#17243A] text-white'
                  : 'border-[#E3E8EF] bg-white text-[#202B3C]'
              }`}
            >
              <div className={`text-xs font-semibold ${isCurrent ? 'text-[#F4BC36]' : 'text-[#697586]'}`}>
                {p.audience}
              </div>
              <h3 className={`mt-1 text-lg font-bold ${isCurrent ? 'text-white' : 'text-[#17243A]'}`}>
                {p.name}
              </h3>
              <div className="mt-3 font-mono text-2xl font-bold tabular-nums">
                ${p.monthlyPriceUsd}
                <span className="text-xs font-normal opacity-75"> / month</span>
              </div>
              <div
                className={`mt-4 grid grid-cols-2 gap-1 border-y py-3 font-mono text-xs tabular-nums ${
                  isCurrent ? 'border-white/15' : 'border-[#E3E8EF]'
                }`}
              >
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
                className={`mt-5 w-full rounded-lg py-2 text-xs font-bold cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-[#F4BC36] text-[#17243A] cursor-default'
                    : 'bg-[#17243A] text-white hover:bg-[#1E2F4A]'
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
  const { activeCompany, offices, updateCompanySettings, integrations, setView } = useApp();
  const [name, setName] = useState(activeCompany?.name || '');
  const [cin, setCin] = useState(activeCompany?.cin || '');
  const [city, setCity] = useState(activeCompany?.city || '');
  const [email, setEmail] = useState(activeCompany?.contactEmail || '');
  const [femaleFirstDropPolicy, setFemaleFirstDropPolicy] = useState<boolean>(
    activeCompany?.settings?.femaleFirstDropPolicy ?? true
  );
  const [defaultCabPreference, setDefaultCabPreference] = useState<CabSelectionMode>(
    activeCompany?.settings?.defaultCabPreference ?? 'auto'
  );
  const [maxRideDurationMin, setMaxRideDurationMin] = useState<number>(
    activeCompany?.settings?.maxRideDurationMin ?? 60
  );
  const [maxDetourRatio, setMaxDetourRatio] = useState<number>(
    activeCompany?.settings?.maxDetourRatio ?? 1.8
  );
  const [defaultPickupWindowMin, setDefaultPickupWindowMin] = useState<number>(
    activeCompany?.settings?.defaultPickupWindowMin ?? 60
  );
  const [routingProvider, setRoutingProvider] = useState<'osrm' | 'google_routes' | 'mapbox'>(
    activeCompany?.settings?.routingProvider ?? 'osrm'
  );
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = useState<boolean>(
    activeCompany?.settings?.emailNotificationsEnabled ?? false
  );
  const [whatsappNotificationsEnabled, setWhatsappNotificationsEnabled] = useState<boolean>(
    activeCompany?.settings?.whatsappNotificationsEnabled ?? false
  );

  useEffect(() => {
    if (!activeCompany) return;
    setName(activeCompany.name || '');
    setCin(activeCompany.cin || '');
    setCity(activeCompany.city || '');
    setEmail(activeCompany.contactEmail || '');
    setFemaleFirstDropPolicy(activeCompany.settings?.femaleFirstDropPolicy ?? true);
    setDefaultCabPreference(activeCompany.settings?.defaultCabPreference ?? 'auto');
    setMaxRideDurationMin(activeCompany.settings?.maxRideDurationMin ?? 60);
    setMaxDetourRatio(activeCompany.settings?.maxDetourRatio ?? 1.8);
    setDefaultPickupWindowMin(activeCompany.settings?.defaultPickupWindowMin ?? 60);
    setRoutingProvider(activeCompany.settings?.routingProvider ?? 'osrm');
    setEmailNotificationsEnabled(activeCompany.settings?.emailNotificationsEnabled ?? false);
    setWhatsappNotificationsEnabled(activeCompany.settings?.whatsappNotificationsEnabled ?? false);
  }, [activeCompany]);

  const hqOffice = offices.find((o) => o.id === 'off-mohali-hq') || offices[0];

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompany) return;
    updateCompanySettings(activeCompany.id, {
      name: name.trim(),
      cin: cin.trim(),
      city: city.trim(),
      contactEmail: email.trim(),
      settings: {
        maxRideDurationMin: Math.max(15, Math.min(240, Number(maxRideDurationMin) || 60)),
        maxDetourRatio: Math.max(1, Math.min(4, Number(maxDetourRatio) || 1.8)),
        defaultPickupWindowMin: Math.max(15, Math.min(180, Number(defaultPickupWindowMin) || 60)),
        routingProvider,
        emailNotificationsEnabled,
        whatsappNotificationsEnabled,
        currency: activeCompany.settings?.currency ?? 'INR',
        timezone: activeCompany.settings?.timezone ?? 'Asia/Kolkata',
        language: activeCompany.settings?.language ?? 'en',
        femaleFirstDropPolicy,
        defaultCabPreference,
      },
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <form onSubmit={save} className="rounded-lg border border-[#E3E8EF] bg-white p-6 space-y-6 lg:col-span-8">
        <div>
          <h2 className="text-base font-bold text-[#17243A]">Company Profile &amp; Routing Policy</h2>
          <p className="mt-0.5 text-xs text-[#697586]">
            Official legal details, default cab preferences, drop safety rules, and optimization constraints.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#202B3C]">Legal Company Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#E3E8EF] px-3 py-2 text-sm text-[#202B3C] focus:border-[#17243A] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#202B3C]">CIN (Corporate Identification Number)</label>
            <input
              value={cin}
              onChange={(e) => setCin(e.target.value)}
              placeholder="U52293DL2023PTC414387"
              className="mt-1 w-full rounded-md border border-[#E3E8EF] px-3 py-2 font-mono text-xs text-[#202B3C] focus:border-[#17243A] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#202B3C]">Headquarters City</label>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#E3E8EF] px-3 py-2 text-sm text-[#202B3C] focus:border-[#17243A] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#202B3C]">Transport Desk Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-[#E3E8EF] px-3 py-2 text-sm text-[#202B3C] focus:border-[#17243A] focus:outline-none"
            />
          </div>
        </div>

        {/* Default Office */}
        {hqOffice && (
          <div className="border-t border-[#E3E8EF] pt-4 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#17243A]">Default Office Routing Base</div>
              <p className="mt-1 text-xs text-[#697586]">{hqOffice.address}</p>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-[#697586]">
                Coordinates: {hqOffice.lat.toFixed(6)}, {hqOffice.lng.toFixed(6)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setView('offices')}
              className="rounded-md border border-[#E3E8EF] bg-[#F4F6F9] px-3 py-1.5 text-[11px] font-semibold text-[#17243A] hover:bg-[#E3E8EF] cursor-pointer"
            >
              Manage Offices
            </button>
          </div>
        )}

        {/* Default Cab & Optimization Constraints */}
        <div className="border-t border-[#E3E8EF] pt-4 space-y-3.5">
          <div className="text-xs font-bold text-[#17243A]">Roster &amp; Route Optimization Defaults</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-[11px] font-semibold text-[#697586]">Default Cab Preference</label>
              <select
                value={defaultCabPreference}
                onChange={(e) => setDefaultCabPreference(e.target.value as CabSelectionMode)}
                className="mt-1 w-full rounded-md border border-[#E3E8EF] bg-white px-2.5 py-2 text-xs font-medium text-[#202B3C]"
              >
                <option value="auto">Automatic Selection</option>
                <option value="4-seater">4-Seater (Sedan)</option>
                <option value="6-seater">6-Seater (SUV/MUV)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#697586]">Max Ride (min)</label>
              <input
                type="number"
                min={15}
                max={240}
                value={maxRideDurationMin}
                onChange={(e) => setMaxRideDurationMin(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-[#E3E8EF] px-2.5 py-2 font-mono text-xs tabular-nums text-[#202B3C]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#697586]">Max Detour Ratio</label>
              <input
                type="number"
                step={0.1}
                min={1}
                max={4}
                value={maxDetourRatio}
                onChange={(e) => setMaxDetourRatio(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-[#E3E8EF] px-2.5 py-2 font-mono text-xs tabular-nums text-[#202B3C]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#697586]">Pickup Window (min)</label>
              <input
                type="number"
                min={15}
                max={180}
                value={defaultPickupWindowMin}
                onChange={(e) => setDefaultPickupWindowMin(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-[#E3E8EF] px-2.5 py-2 font-mono text-xs tabular-nums text-[#202B3C]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#697586]">Routing Provider</label>
            <select
              value={routingProvider}
              onChange={(e) => setRoutingProvider(e.target.value as typeof routingProvider)}
              className="mt-1 w-full max-w-xs rounded-md border border-[#E3E8EF] bg-white px-2.5 py-2 text-xs font-medium text-[#202B3C]"
            >
              <option value="osrm">OSRM (OpenStreetMap Real Road Network)</option>
              <option value="google_routes">Google Routes API (requires server key)</option>
              <option value="mapbox">Mapbox Directions (requires server key)</option>
            </select>
          </div>
        </div>

        {/* Policies & Notifications */}
        <div className="border-t border-[#E3E8EF] pt-4 space-y-3">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={femaleFirstDropPolicy}
              onChange={(e) => setFemaleFirstDropPolicy(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[#E3E8EF] text-[#17243A] focus:ring-[#168C83]"
            />
            <div>
              <div className="text-xs font-bold text-[#17243A]">
                Enable Female-First, Male-Last Drop Policy (Default)
              </div>
              <p className="mt-0.5 text-[11px] text-[#697586] leading-relaxed">
                On drop trips, every cab drops female employees before male employees and keeps a male employee as the final stop whenever any male is assigned. Missing gender values are never guessed and stay flagged for admin review.
              </p>
            </div>
          </label>

          <div className="flex flex-wrap gap-6 pt-1">
            <label className="flex items-center gap-2 text-xs text-[#202B3C] cursor-pointer">
              <input
                type="checkbox"
                checked={emailNotificationsEnabled}
                onChange={(e) => setEmailNotificationsEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-[#E3E8EF] text-[#17243A]"
              />
              <span>Email dispatch notifications</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#202B3C] cursor-pointer">
              <input
                type="checkbox"
                checked={whatsappNotificationsEnabled}
                onChange={(e) => setWhatsappNotificationsEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-[#E3E8EF] text-[#17243A]"
              />
              <span>WhatsApp route alerts</span>
            </label>
          </div>
        </div>

        <button
          type="submit"
          className="rounded-lg bg-[#F4BC36] px-5 py-2.5 text-xs font-bold text-[#17243A] hover:bg-[#E0A822] transition-colors cursor-pointer"
        >
          Save Settings
        </button>
      </form>

      <section className="rounded-lg border border-[#E3E8EF] bg-white p-6 lg:col-span-4 h-fit">
        <h2 className="text-base font-bold text-[#17243A]">Connected Services</h2>
        <p className="mt-1 text-xs text-[#697586]">
          Live backend integration readiness.
        </p>
        <dl className="mt-4 space-y-2.5 text-xs">
          {[
            ['Road Routing Matrix', integrations.routingProvider],
            ['Document OCR', integrations.ocrConfigured ? 'Configured' : 'Key required'],
            ['Document Storage', 'Server tenant storage'],
            ['Google Maps Key', integrations.googleMapsConfigured ? 'Configured' : 'Optional (OSRM active)'],
            ['OR-Tools Service', integrations.orToolsConfigured ? 'Connected' : 'Built-in solver active'],
            ['Stripe Billing', integrations.paymentsConfigured ? 'Configured' : 'Not configured'],
            ['SMTP Email', integrations.emailConfigured ? 'Configured' : 'In-app feed only'],
            ['WhatsApp API', integrations.whatsappConfigured ? 'Configured' : 'Not configured'],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-[#E3E8EF] pb-2">
              <dt className="text-[#697586]">{k}</dt>
              <dd className="font-semibold text-[#17243A] text-right">{v}</dd>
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
    <div className="max-w-xl rounded-lg border border-[#E3E8EF] bg-white p-6 space-y-4">
      <h2 className="text-base font-bold text-[#17243A]">Account &amp; Workspace Profile</h2>
      <dl className="space-y-3 text-xs">
        <div className="flex justify-between border-b border-[#E3E8EF] pb-2">
          <dt className="text-[#697586]">Name</dt>
          <dd className="font-semibold text-[#17243A]">{user?.displayName || 'Transport Admin'}</dd>
        </div>
        <div className="flex justify-between border-b border-[#E3E8EF] pb-2">
          <dt className="text-[#697586]">Email</dt>
          <dd className="font-mono text-[#202B3C]">{user?.email || 'Not signed in'}</dd>
        </div>
        <div className="flex justify-between border-b border-[#E3E8EF] pb-2">
          <dt className="text-[#697586]">Active Role</dt>
          <dd className="font-semibold capitalize text-[#17243A]">{role.replace('_', ' ')}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-[#697586]">Company</dt>
          <dd className="font-medium text-[#202B3C]">{activeCompany?.name}</dd>
        </div>
      </dl>

      <div className="flex gap-3 pt-2">
        {isDemoMode && (
          <button
            onClick={signInGoogle}
            className="rounded-lg bg-[#F4BC36] px-4 py-2 text-xs font-bold text-[#17243A] hover:bg-[#E0A822] cursor-pointer"
          >
            Sign In with Google
          </button>
        )}
        <button
          onClick={signOutUser}
          className="rounded-lg border border-[#E3E8EF] px-4 py-2 text-xs font-semibold text-[#17243A] hover:bg-[#F4F6F9] cursor-pointer"
        >
          {user ? 'Sign Out' : 'Return to Landing Page'}
        </button>
      </div>
    </div>
  );
};

export const NotificationsView: React.FC = () => {
  const { notifications, markNotificationRead, markAllNotificationsRead } = useApp();
  const unread = notifications.filter((n) => !n.read).length;

  return (
    <div className="rounded-lg border border-[#E3E8EF] bg-white p-6">
      <div className="flex items-center justify-between border-b border-[#E3E8EF] pb-3">
        <div>
          <h2 className="text-base font-bold text-[#17243A]">Notifications</h2>
          <p className="text-xs text-[#697586]">{unread} unread operational alert{unread === 1 ? '' : 's'}</p>
        </div>
        {unread > 0 && (
          <button
            onClick={markAllNotificationsRead}
            className="text-xs font-semibold text-[#168C83] hover:underline cursor-pointer"
          >
            Mark all read
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="pt-4">
          <EmptyState
            icon={Bell}
            title="No notifications yet"
            description="Roster approvals, route alerts, and dispatch updates will appear here."
          />
        </div>
      ) : (
        <div className="mt-2 divide-y divide-[#E3E8EF]">
          {notifications.map((n) => (
            <div key={n.id} className={`flex items-start justify-between gap-4 py-3 ${n.read ? 'opacity-60' : ''}`}>
              <div>
                <div className="text-xs font-bold text-[#17243A]">
                  {n.title} · <span className="font-normal capitalize text-[#697586]">{n.category}</span>
                </div>
                <p className="mt-0.5 text-xs text-[#697586]">{n.message}</p>
                <div className="mt-1 font-mono text-[11px] text-[#697586]">
                  {new Date(n.createdAt).toLocaleString()}
                </div>
              </div>
              {!n.read && (
                <button
                  onClick={() => markNotificationRead(n.id)}
                  className="shrink-0 rounded-md border border-[#E3E8EF] px-2.5 py-1 text-[11px] font-semibold text-[#17243A] hover:bg-[#F4F6F9] cursor-pointer"
                >
                  Mark read
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const AuditLogsView: React.FC = () => {
  const { auditLogs } = useApp();
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (a) =>
        a.action.toLowerCase().includes(q) ||
        a.target.toLowerCase().includes(q) ||
        a.actorEmail.toLowerCase().includes(q) ||
        (a.details || '').toLowerCase().includes(q)
    );
  }, [auditLogs, query]);

  return (
    <div className="space-y-4">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#697586]" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search actor, action, target, or details..."
          className="w-full rounded-lg border border-[#E3E8EF] bg-white py-2 pl-8 pr-3 text-xs text-[#202B3C] focus:border-[#17243A] focus:outline-none"
        />
      </div>

      <div className="overflow-x-auto rounded-lg border border-[#E3E8EF] bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#E3E8EF] bg-[#F4F6F9] text-[#697586]">
            <tr>
              <th className="px-4 py-3 font-semibold">Timestamp</th>
              <th className="py-3 pr-4 font-semibold">Actor</th>
              <th className="py-3 pr-4 font-semibold">Action</th>
              <th className="py-3 pr-4 font-semibold">Target</th>
              <th className="px-4 py-3 font-semibold">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3E8EF]">
            {filtered.map((a) => (
              <tr key={a.id} className="hover:bg-[#F4F6F9]/50">
                <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-[#697586]">
                  {new Date(a.createdAt).toLocaleString()}
                </td>
                <td className="py-3 pr-4 font-mono text-[11px] text-[#202B3C]">{a.actorEmail}</td>
                <td className="py-3 pr-4 font-mono font-semibold text-[#17243A]">{a.action}</td>
                <td className="py-3 pr-4 text-[#202B3C]">{a.target}</td>
                <td className="px-4 py-3 text-[#697586]">{a.details || '-'}</td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs text-[#697586]">
                  No audit log entries match your search.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
