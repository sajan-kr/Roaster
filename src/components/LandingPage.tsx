import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  MapPin,
  Route as RouteIcon,
  ShieldCheck,
  Smartphone,
  Truck,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { AuthModal } from './AuthModal.tsx';
import heroFleetImg from '../assets/images/smartcab_hero_fleet_1797618339198.jpg';
import cityCorridorImg from '../assets/images/smartcab_city_corridor_1797618337760.jpg';
import morningPickupImg from '../assets/images/smartcab_morning_pickup_1797618339605.jpg';

export const LandingPage: React.FC = () => {
  const { plans, enterDemoRole, setView, signInGoogle, user } = useApp();
  const [authOpen, setAuthOpen] = useState(false);

  const openWorkspace = () => {
    if (user) {
      setView('dashboard');
    } else {
      enterDemoRole('company_admin', 'dashboard');
    }
  };

  return (
    <div className="min-h-screen bg-white text-[#0F172A]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="text-xl font-extrabold tracking-tight text-[#0B1F3A] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            SmartCab
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#routing" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Routing
            </a>
            <a href="#portals" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Portals
            </a>
            <a href="#pricing" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Plans
            </a>
            <a href="#architecture" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Security
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={openWorkspace}
              className="rounded-md bg-[#0B1F3A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#122B4E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Workspace
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Split Section */}
        <section className="bg-[#0B1F3A] text-white">
          <div className="mx-auto grid max-w-[1240px] grid-cols-1 items-stretch gap-12 px-6 py-16 lg:grid-cols-12 lg:py-20">
            <div className="flex flex-col justify-center lg:col-span-6">
              <p className="text-sm font-medium text-[#F59E0B] tracking-wide">
                Multi-company employee transportation platform
              </p>
              <h1 className="mt-4 text-4xl font-bold leading-[1.12] tracking-tight text-white sm:text-5xl">
                Road-aware cab rosters built for real commutes.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-200">
                SmartCab replaces manual spreadsheets and sector-number guesswork with GPS
                geocoding, actual road distance matrices, capacity-constrained routing, and
                dedicated portals for admins, vendors, drivers, and employees.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  onClick={openWorkspace}
                  className="inline-flex items-center gap-2 rounded-md bg-[#F59E0B] px-6 py-3 text-sm font-bold text-[#0B1F3A] hover:bg-[#D97706] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Launch Operations Console
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setAuthOpen(true)}
                  className="rounded-md border border-white/25 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign In
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[300px] overflow-hidden rounded-lg border border-white/10 bg-[#122B4E]">
                <img
                  src={heroFleetImg}
                  alt="Corporate sedans arriving at a modern campus lobby at dusk"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#071426]/80 via-[#071426]/20 to-transparent" />
                <div className="absolute bottom-5 left-5 right-5 text-sm text-white/95">
                  <div className="font-semibold">Live Multi-Shift Dispatch</div>
                  <div className="mt-0.5 text-xs text-slate-200">
                    Morning · General · Evening · Overnight shifts with midnight date continuity
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width Key Operational Capabilities Strip */}
        <section className="border-b border-slate-200 bg-[#F4F6F9]">
          <div className="mx-auto grid max-w-[1240px] grid-cols-2 divide-x divide-y divide-slate-200 lg:grid-cols-4 lg:divide-y-0">
            {[
              { label: 'Road Matrix', value: 'Real Driving Roads', sub: 'OSRM & Google Routes ready' },
              { label: 'Hard Constraints', value: 'Zero Overbooking', sub: 'Capacity, detour & ride caps' },
              { label: 'Shift Support', value: 'Overnight Ready', sub: 'Cross-midnight ETA rollover' },
              { label: 'Tenant Model', value: '5 Role Portals', sub: 'Company-isolated access rules' },
            ].map((item) => (
              <div key={item.label} className="px-6 py-7">
                <div className="text-xs font-medium text-slate-500">{item.label}</div>
                <div className="mt-1 text-lg font-bold text-[#0B1F3A]">{item.value}</div>
                <div className="mt-1 text-xs text-slate-600">{item.sub}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Geographical Routing Proof Section */}
        <section id="routing" className="mx-auto max-w-[1240px] px-6 py-20">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-[#0B1F3A]">
                <img
                  src={cityCorridorImg}
                  alt="Aerial view of modern arterial highway interchange at dusk"
                  referrerPolicy="no-referrer"
                  className="aspect-[4/3] w-full object-cover"
                />
              </div>
            </div>
            <div className="lg:col-span-6">
              <h2 className="text-3xl font-bold tracking-tight text-[#0B1F3A]">
                Proximity by road connectivity, never by sector label.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-slate-600">
                SmartCab works for any city worldwide. Rather than grouping riders by PIN code
                or locality name, our solver builds an actual origin-destination road distance
                and travel-time matrix before sequencing stops.
              </p>
              <div className="mt-8 space-y-5 border-t border-slate-200 pt-6">
                {[
                  {
                    title: '01. Cross-boundary clustering',
                    desc: 'Neighbors across city borders—such as Mohali Sector 70 and Chandigarh Sector 45—share a cab when driving time is shorter.',
                  },
                  {
                    title: '02. Honest constraint reporting',
                    desc: 'Invalid GPS pins, full fleets, and riders exceeding maximum ride duration are flagged with explicit reason codes rather than silently forced.',
                  },
                  {
                    title: '03. Alternative plan comparison',
                    desc: 'Compare Balanced, Minimum Road Distance, and Fastest Employee Ride plans before approving and locking a shift roster.',
                  },
                ].map((step) => (
                  <div key={step.title}>
                    <h3 className="text-sm font-bold text-[#0B1F3A]">{step.title}</h3>
                    <p className="mt-1 text-sm text-slate-600">{step.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Five Role Portals Interactive Launcher */}
        <section id="portals" className="border-y border-slate-200 bg-[#F4F6F9] py-20">
          <div className="mx-auto max-w-[1240px] px-6">
            <div className="max-w-2xl">
              <h2 className="text-3xl font-bold tracking-tight text-[#0B1F3A]">
                Dedicated workspaces for every role.
              </h2>
              <p className="mt-3 text-base text-slate-600">
                Explore the live sample workspace anchored in the Tricity test corridor (Mohali,
                Chandigarh, Zirakpur, Panchkula, Kharar, and Sunny Enclave).
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {[
                {
                  role: 'company_admin' as const,
                  view: 'dashboard' as const,
                  icon: Building2,
                  title: 'Company Admin',
                  desc: 'Manage employees, bulk Excel imports, shifts, fleet, route optimization, roster approvals, and downloadable reports.',
                },
                {
                  role: 'super_admin' as const,
                  view: 'super_admin' as const,
                  icon: ShieldCheck,
                  title: 'Super Admin',
                  desc: 'Approve or suspend tenant companies, adjust subscription limits, track platform usage, and resolve support tickets.',
                },
                {
                  role: 'vendor' as const,
                  view: 'vendor_portal' as const,
                  icon: Truck,
                  title: 'Cab Vendor Portal',
                  desc: 'Review assigned rosters, track authorized vehicles and drivers, export route sheets, and submit replacement requests.',
                },
                {
                  role: 'driver' as const,
                  view: 'driver_portal' as const,
                  icon: RouteIcon,
                  title: 'Driver Portal',
                  desc: 'Mobile-friendly pickup sequence, external map navigation, mark riders picked up or no-show, and complete trips.',
                },
                {
                  role: 'employee' as const,
                  view: 'employee_portal' as const,
                  icon: Smartphone,
                  title: 'Employee Portal',
                  desc: 'Check assigned cab, pickup ETA, driver contact, route map, request address corrections, or report missed pickups.',
                },
                {
                  role: 'company_admin' as const,
                  view: 'optimizer' as const,
                  icon: MapPin,
                  title: 'Live Route Optimizer',
                  desc: 'Configure ride caps, detour limits, and objective weights, then inspect real road polylines on the interactive map.',
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.title}
                    onClick={() => enterDemoRole(card.role, card.view)}
                    className="group flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 text-left transition-colors hover:border-[#0B1F3A] cursor-pointer"
                  >
                    <div>
                      <Icon className="h-5 w-5 text-[#0B1F3A]" />
                      <h3 className="mt-4 text-base font-bold text-[#0B1F3A]">{card.title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-600">{card.desc}</p>
                    </div>
                    <div className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[#D97706] group-hover:text-[#0B1F3A] transition-colors">
                      Open Portal
                      <ArrowRight className="h-4 w-4" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Subscription Plans */}
        <section id="pricing" className="mx-auto max-w-[1240px] px-6 py-20">
          <div className="max-w-2xl">
            <h2 className="text-3xl font-bold tracking-tight text-[#0B1F3A]">
              Predictable plans built for multi-tenant scale.
            </h2>
            <p className="mt-3 text-base text-slate-600">
              Start with a single-office pilot and expand across regional hubs with clear capacity
              limits per plan.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-3">
            {plans.map((plan, idx) => (
              <div
                key={plan.id}
                className={`flex flex-col rounded-lg border p-7 ${
                  idx === 1 ? 'border-[#0B1F3A] bg-[#0B1F3A] text-white' : 'border-slate-200 bg-white text-[#0F172A]'
                }`}
              >
                <div className={`text-sm font-semibold ${idx === 1 ? 'text-[#F59E0B]' : 'text-slate-500'}`}>
                  {plan.audience}
                </div>
                <h3 className="mt-2 text-xl font-bold">{plan.name}</h3>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="font-mono text-3xl font-bold tabular-nums">${plan.monthlyPriceUsd}</span>
                  <span className={`text-sm ${idx === 1 ? 'text-slate-300' : 'text-slate-500'}`}>/ month</span>
                </div>

                <div className={`mt-6 grid grid-cols-2 gap-y-2 border-y py-4 text-xs font-mono tabular-nums ${idx === 1 ? 'border-white/15 text-slate-200' : 'border-slate-200 text-slate-600'}`}>
                  <div>Employees: {plan.maxEmployees}</div>
                  <div>Vehicles: {plan.maxVehicles}</div>
                  <div>Offices: {plan.maxOffices}</div>
                  <div>Runs/mo: {plan.maxOptimizationsPerMonth}</div>
                </div>

                <ul className="mt-5 flex-1 space-y-2.5 text-sm">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className={`mt-0.5 h-4 w-4 shrink-0 ${idx === 1 ? 'text-[#F59E0B]' : 'text-[#0B1F3A]'}`} />
                      <span className={idx === 1 ? 'text-slate-100' : 'text-slate-700'}>{feat}</span>
                    </li>
                  ))}
                </ul>

                <button
                  onClick={() => enterDemoRole('company_admin', 'subscriptions')}
                  className={`mt-7 w-full rounded-md py-2.5 text-sm font-semibold transition-colors cursor-pointer ${
                    idx === 1
                      ? 'bg-[#F59E0B] text-[#0B1F3A] hover:bg-[#D97706] hover:text-white'
                      : 'border border-slate-300 text-[#0B1F3A] hover:bg-slate-50'
                  }`}
                >
                  Configure Plan
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Commuter & Security Editorial Section */}
        <section id="architecture" className="border-t border-slate-200 bg-[#F4F6F9] py-20">
          <div className="mx-auto grid max-w-[1240px] grid-cols-1 items-center gap-12 px-6 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <h2 className="text-3xl font-bold tracking-tight text-[#0B1F3A]">
                Privacy-first employee address protection.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-slate-600">
                Residential addresses and personal contact numbers are stored in a dedicated,
                restricted collection separated from operational routing records. Role-based
                security policies prevent cross-company access and keep audit logs append-only.
              </p>
              <div className="mt-6 flex flex-wrap gap-6 text-sm text-slate-700">
                <span className="inline-flex items-center gap-2 font-medium">
                  <ShieldCheck className="h-4 w-4 text-[#0B1F3A]" />
                  Tenant isolation by company ID
                </span>
                <span className="inline-flex items-center gap-2 font-medium">
                  <Users className="h-4 w-4 text-[#0B1F3A]" />
                  Strict 5-role permissions
                </span>
              </div>
              <div className="mt-8">
                <button
                  onClick={() => (user ? setView('dashboard') : signInGoogle())}
                  className="rounded-md bg-[#0B1F3A] px-6 py-3 text-sm font-semibold text-white hover:bg-[#122B4E] transition-colors cursor-pointer"
                >
                  {user ? 'Go to Dashboard' : 'Sign In with Google'}
                </button>
              </div>
            </div>
            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                <img
                  src={morningPickupImg}
                  alt="Corporate employee boarding a clean morning shuttle sedan"
                  referrerPolicy="no-referrer"
                  className="aspect-[4/3] w-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-10">
        <div className="mx-auto flex max-w-[1240px] flex-col items-start justify-between gap-4 px-6 text-sm text-slate-500 sm:flex-row sm:items-center">
          <div>
            <span className="font-bold text-[#0B1F3A]">SmartCab</span> · Employee Transportation &amp; Cab Roster Platform
          </div>
          <div className="flex items-center gap-6">
            <button onClick={() => enterDemoRole('company_admin', 'dashboard')} className="hover:text-[#0B1F3A] cursor-pointer">
              Company Console
            </button>
            <button onClick={() => enterDemoRole('driver', 'driver_portal')} className="hover:text-[#0B1F3A] cursor-pointer">
              Driver Portal
            </button>
            <button onClick={() => enterDemoRole('employee', 'employee_portal')} className="hover:text-[#0B1F3A] cursor-pointer">
              Employee Portal
            </button>
          </div>
        </div>
      </footer>

      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} />}
    </div>
  );
};
