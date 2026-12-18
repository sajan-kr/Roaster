import React, { useState } from 'react';
import {
  Bell,
  Building2,
  Car,
  ClipboardList,
  Clock,
  CreditCard,
  FileBarChart2,
  FileSpreadsheet,
  Home,
  LayoutDashboard,
  LogOut,
  Map,
  Menu,
  Route,
  ScrollText,
  Settings,
  ShieldCheck,
  Smartphone,
  Truck,
  UserCircle,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import type { AppView, UserRole } from '../lib/types.ts';

interface NavGroup {
  label: string;
  items: { id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const NAV_BY_ROLE: Record<UserRole, NavGroup[]> = {
  super_admin: [
    {
      label: 'Platform',
      items: [
        { id: 'super_admin', label: 'Super Admin', icon: ShieldCheck },
        { id: 'subscriptions', label: 'Plans & Billing', icon: CreditCard },
        { id: 'reports', label: 'Reports', icon: FileBarChart2 },
        { id: 'audit_logs', label: 'Audit Logs', icon: ScrollText },
      ],
    },
    {
      label: 'Tenant Inspection',
      items: [
        { id: 'dashboard', label: 'Company Overview', icon: LayoutDashboard },
        { id: 'employees', label: 'Employees', icon: Users },
        { id: 'optimizer', label: 'Route Optimizer', icon: Route },
        { id: 'roster', label: 'Cab Rosters', icon: ClipboardList },
        { id: 'map', label: 'Interactive Map', icon: Map },
      ],
    },
  ],
  company_admin: [
    {
      label: 'Operations',
      items: [
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'optimizer', label: 'Route Optimizer', icon: Route },
        { id: 'roster', label: 'Cab Rosters', icon: ClipboardList },
        { id: 'map', label: 'Interactive Map', icon: Map },
      ],
    },
    {
      label: 'People & Schedule',
      items: [
        { id: 'employees', label: 'Employees', icon: Users },
        { id: 'import', label: 'Excel / CSV Import', icon: FileSpreadsheet },
        { id: 'offices', label: 'Offices', icon: Building2 },
        { id: 'shifts', label: 'Shifts', icon: Clock },
      ],
    },
    {
      label: 'Fleet',
      items: [
        { id: 'vendors', label: 'Vendors', icon: Truck },
        { id: 'vehicles', label: 'Vehicles', icon: Car },
        { id: 'drivers', label: 'Drivers', icon: UserCheck },
      ],
    },
    {
      label: 'Administration',
      items: [
        { id: 'reports', label: 'Reports', icon: FileBarChart2 },
        { id: 'subscriptions', label: 'Subscription', icon: CreditCard },
        { id: 'notifications', label: 'Notifications', icon: Bell },
        { id: 'audit_logs', label: 'Audit Logs', icon: ScrollText },
        { id: 'settings', label: 'Company Settings', icon: Settings },
        { id: 'profile', label: 'Profile', icon: UserCircle },
      ],
    },
  ],
  vendor: [
    {
      label: 'Vendor Workspace',
      items: [
        { id: 'vendor_portal', label: 'Vendor Portal', icon: Truck },
        { id: 'vehicles', label: 'Vehicles', icon: Car },
        { id: 'drivers', label: 'Drivers', icon: UserCheck },
        { id: 'roster', label: 'Assigned Rosters', icon: ClipboardList },
        { id: 'map', label: 'Route Map', icon: Map },
        { id: 'reports', label: 'Reports', icon: FileBarChart2 },
        { id: 'profile', label: 'Profile', icon: UserCircle },
      ],
    },
  ],
  driver: [
    {
      label: 'Driver Workspace',
      items: [
        { id: 'driver_portal', label: 'My Trips', icon: Route },
        { id: 'map', label: 'Route Map', icon: Map },
        { id: 'notifications', label: 'Notifications', icon: Bell },
        { id: 'profile', label: 'Profile', icon: UserCircle },
      ],
    },
  ],
  employee: [
    {
      label: 'Employee Workspace',
      items: [
        { id: 'employee_portal', label: 'My Commute', icon: Smartphone },
        { id: 'map', label: 'Assigned Route', icon: Map },
        { id: 'notifications', label: 'Notifications', icon: Bell },
        { id: 'profile', label: 'Profile', icon: UserCircle },
      ],
    },
  ],
};

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  company_admin: 'Company Admin',
  vendor: 'Cab Vendor',
  driver: 'Driver',
  employee: 'Employee',
};

const VIEW_TITLES: Record<AppView, string> = {
  landing: 'SmartCab',
  super_admin: 'Super Admin Console',
  dashboard: 'Company Dashboard',
  employees: 'Employee Management',
  import: 'Excel / CSV Import',
  offices: 'Office Locations',
  shifts: 'Shift Management',
  vendors: 'Vendor Management',
  vehicles: 'Vehicle Fleet',
  drivers: 'Driver Roster',
  optimizer: 'Route Optimizer',
  roster: 'Cab Roster Generator',
  map: 'Interactive Route Map',
  employee_portal: 'Employee Portal',
  driver_portal: 'Driver Portal',
  vendor_portal: 'Vendor Portal',
  reports: 'Reports & Analytics',
  subscriptions: 'Subscription Management',
  settings: 'Company Settings',
  profile: 'User Profile',
  notifications: 'Notifications',
  audit_logs: 'Audit Logs',
};

export const WorkspaceShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    view,
    setView,
    role,
    enterDemoRole,
    isDemoMode,
    user,
    signOutUser,
    activeCompany,
    notifications,
    toast,
    dismissToast,
  } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const groups = NAV_BY_ROLE[role];

  const handleNav = (id: AppView) => {
    setView(id);
    setSidebarOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-[#F4F6F9] text-[#0F172A]">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#071426]/60 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[252px] flex-col bg-[#0B1F3A] text-white transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
          <button
            onClick={() => setView('landing')}
            className="text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            SmartCab
          </button>
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
            className="rounded p-1 text-slate-300 hover:text-white lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {groups.map((group) => (
            <div key={group.label}>
              <div className="px-3 pb-2 text-[11px] font-semibold tracking-wider text-slate-400">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = view === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleNav(item.id)}
                      className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#F59E0B] text-[#0B1F3A] font-semibold'
                          : 'text-slate-200 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                      {item.id === 'notifications' && unreadCount > 0 && (
                        <span
                          className={`ml-auto font-mono text-xs tabular-nums ${
                            active ? 'text-[#0B1F3A]' : 'text-[#F59E0B]'
                          }`}
                        >
                          {unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/10 p-3 space-y-1">
          <button
            onClick={() => setView('landing')}
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Home className="h-4 w-4" />
            <span>Landing Page</span>
          </button>
          <button
            onClick={signOutUser}
            className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>{user ? 'Sign Out' : 'Exit Workspace'}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold text-[#0B1F3A]">
                {VIEW_TITLES[view]}
              </h1>
              <div className="truncate text-xs text-slate-500">
                {activeCompany?.name || 'SmartCab Workspace'}
                <span className="mx-1.5" aria-hidden="true">·</span>
                {ROLE_LABELS[role]}
                {isDemoMode && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="text-[#D97706] font-medium">Sample Dataset</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <label className="hidden sm:flex items-center gap-2 text-xs text-slate-500">
              <span>Role:</span>
              <select
                value={role}
                onChange={(e) => enterDemoRole(e.target.value as UserRole)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#0B1F3A] focus:border-[#0B1F3A] focus:outline-none"
              >
                <option value="company_admin">Company Admin</option>
                <option value="super_admin">Super Admin</option>
                <option value="vendor">Cab Vendor</option>
                <option value="driver">Driver</option>
                <option value="employee">Employee</option>
              </select>
            </label>

            <button
              onClick={() => setView('notifications')}
              aria-label="Notifications"
              className="relative rounded-md border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 hover:text-[#0B1F3A] cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#F59E0B] px-1 font-mono text-[10px] font-bold text-[#0B1F3A]">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6">
          {children}
        </main>
      </div>

      {/* Inline Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-lg border px-4 py-3 text-sm font-medium shadow-lg ${
            toast.type === 'error'
              ? 'border-red-300 bg-red-50 text-red-900'
              : toast.type === 'info'
              ? 'border-slate-300 bg-white text-[#0B1F3A]'
              : 'border-[#0B1F3A] bg-[#0B1F3A] text-white'
          }`}
        >
          <span>{toast.message}</span>
          <button
            onClick={dismissToast}
            aria-label="Dismiss"
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};
