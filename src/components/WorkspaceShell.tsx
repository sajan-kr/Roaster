import React, { useState } from 'react';
import {
  Bell,
  CalendarPlus,
  Car,
  Clock,
  CreditCard,
  FileBarChart2,
  Home,
  LayoutDashboard,
  LogOut,
  Map,
  MapPin,
  Menu,
  Plus,
  Route,
  ScrollText,
  Settings,
  ShieldCheck,
  Smartphone,
  Truck,
  UserCircle,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import type { AppView, UserRole } from '../lib/types.ts';

interface NavGroup {
  label?: string;
  items: { id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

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
  dashboard: 'Dashboard',
  create_roster: 'Create Roster',
  employees: 'Employees',
  add_employee: 'Add Employee',
  address_verification: 'Address Verification',
  import: 'Create Roster',
  smart_upload: 'Create Roster',
  offices: 'Shift Management',
  shifts: 'Shift Management',
  schedule: 'Shift Management',
  vendors: 'Vehicles & Drivers',
  vehicles: 'Vehicles & Drivers',
  drivers: 'Vehicles & Drivers',
  fleet: 'Vehicles & Drivers',
  optimizer: 'Create Roster',
  roster: 'Routes & Map',
  map: 'Routes & Map',
  employee_portal: 'My Commute',
  driver_portal: 'My Trips',
  vendor_portal: 'Vendor Portal',
  reports: 'Reports',
  subscriptions: 'Settings',
  settings: 'Settings',
  profile: 'Account Profile',
  notifications: 'Notifications',
  audit_logs: 'Audit Logs',
};

function isNavItemActive(itemId: AppView, currentView: AppView): boolean {
  if (itemId === currentView) return true;
  if (itemId === 'employees' && (currentView === 'add_employee' || currentView === 'address_verification')) return true;
  if (itemId === 'create_roster' && (currentView === 'smart_upload' || currentView === 'import' || currentView === 'optimizer')) return true;
  if (itemId === 'map' && currentView === 'roster') return true;
  if (itemId === 'vehicles' && (currentView === 'fleet' || currentView === 'vendors' || currentView === 'drivers')) return true;
  if (itemId === 'schedule' && (currentView === 'shifts' || currentView === 'offices')) return true;
  if (itemId === 'settings' && (currentView === 'subscriptions' || currentView === 'audit_logs' || currentView === 'notifications' || currentView === 'profile')) return true;
  return false;
}

export const WorkspaceShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    view,
    setView,
    role,
    enterDemoRole,
    user,
    signOutUser,
    activeCompany,
    shifts,
    activeRoster,
    rosters,
    notifications,
    toast,
    dismissToast,
    t,
  } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const currentRoster = activeRoster || rosters[0] || null;
  const todayIso = new Date().toISOString().slice(0, 10);
  const displayDate = currentRoster?.rosterDate || todayIso;
  const displayShift = currentRoster?.shiftName || shifts[0]?.name || 'No Shift';

  const navByRole: Record<UserRole, NavGroup[]> = {
    super_admin: [
      {
        label: 'Platform',
        items: [
          { id: 'super_admin', label: 'Companies', icon: ShieldCheck },
          { id: 'subscriptions', label: 'Plans & Billing', icon: CreditCard },
          { id: 'reports', label: t.navReports, icon: FileBarChart2 },
          { id: 'audit_logs', label: 'Audit Logs', icon: ScrollText },
        ],
      },
      {
        label: 'Workspace View',
        items: [
          { id: 'dashboard', label: t.navDashboard, icon: LayoutDashboard },
          { id: 'create_roster', label: 'Route Planning', icon: CalendarPlus },
          { id: 'employees', label: t.navEmployees, icon: Users },
          { id: 'address_verification', label: 'Address Verification', icon: MapPin },
          { id: 'map', label: 'Route Management', icon: Map },
        ],
      },
    ],
    company_admin: [
      {
        items: [
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'create_roster', label: 'Create Roster', icon: CalendarPlus },
          { id: 'employees', label: 'Employees', icon: Users },
          { id: 'map', label: 'Routes & Map', icon: Map },
          { id: 'vehicles', label: 'Vehicles & Drivers', icon: Car },
          { id: 'schedule', label: 'Shift Management', icon: Clock },
          { id: 'reports', label: 'Reports', icon: FileBarChart2 },
          { id: 'settings', label: 'Settings', icon: Settings },
        ],
      },
    ],
    vendor: [
      {
        label: 'Vendor Workspace',
        items: [
          { id: 'vendor_portal', label: 'Vendor Dashboard', icon: Truck },
          { id: 'fleet', label: t.navVehiclesDrivers, icon: Car },
          { id: 'map', label: t.navRoutesMap, icon: Map },
          { id: 'reports', label: t.navReports, icon: FileBarChart2 },
          { id: 'profile', label: 'Account', icon: UserCircle },
        ],
      },
    ],
    driver: [
      {
        label: 'Driver Workspace',
        items: [
          { id: 'driver_portal', label: 'My Trips', icon: Route },
          { id: 'map', label: 'Route Map', icon: Map },
          { id: 'notifications', label: 'Updates', icon: Bell },
          { id: 'profile', label: 'Account', icon: UserCircle },
        ],
      },
    ],
    employee: [
      {
        label: 'Employee Workspace',
        items: [
          { id: 'employee_portal', label: 'My Commute', icon: Smartphone },
          { id: 'map', label: 'My Route', icon: Map },
          { id: 'notifications', label: 'Updates', icon: Bell },
          { id: 'profile', label: 'Account', icon: UserCircle },
        ],
      },
    ],
  };

  const groups = navByRole[role];
  const isAdmin = role === 'company_admin' || role === 'super_admin';

  const handleNav = (id: AppView) => {
    setView(id);
    setSidebarOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-[#0B1F3A]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#071426]/55 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[244px] flex-col bg-[#0B1F3A] text-white transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
          <button
            onClick={() => setView('dashboard')}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[#F5C518] text-xs font-extrabold text-[#0B1F3A]">
              SC
            </span>
            <span
              className="text-lg font-extrabold tracking-tight text-white whitespace-nowrap"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              SmartCab
            </span>
          </button>
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
            className="rounded p-1 text-slate-300 hover:text-white lg:hidden cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {isAdmin && (
          <div className="px-3 pt-4">
            <button
              onClick={() => handleNav('create_roster')}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-3 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{t.createNewRoster}</span>
            </button>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {groups.map((group, gi) => (
            <div key={group.label || gi}>
              {group.label && (
                <div className="px-3 pb-2 text-[11px] font-semibold tracking-wider text-slate-400">
                  {group.label}
                </div>
              )}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isNavItemActive(item.id, view);
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleNav(item.id)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-white/14 text-white font-semibold'
                          : 'text-slate-300 hover:bg-white/8 hover:text-white'
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#F5C518]' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                      {item.id === 'notifications' && unreadCount > 0 && (
                        <span className="ml-auto rounded-full bg-[#F5C518] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#0B1F3A] tabular-nums">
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
          <div className="px-3 py-2 text-[11px] text-slate-400">
            <div className="truncate font-semibold text-slate-200">{activeCompany?.name || 'SmartCab'}</div>
            <div className="truncate">{activeCompany?.city || 'India'} · {ROLE_LABELS[role]}</div>
          </div>
          <button
            onClick={() => setView('landing')}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Home className="h-4 w-4" />
            <span>Landing Page</span>
          </button>
          <button
            onClick={signOutUser}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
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
              <div className="truncate text-base font-bold text-[#0B1F3A]">
                {VIEW_TITLES[view]}
              </div>
              <div className="truncate text-xs text-slate-500">
                {activeCompany?.name || 'SmartCab Workspace'}
                {activeCompany?.city && (
                  <>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>{activeCompany.city}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden xl:flex items-center gap-3 border-r border-slate-200 pr-3 text-xs text-slate-600">
              <span className="font-mono tabular-nums text-slate-700">{displayDate}</span>
              <span className="text-slate-300">|</span>
              <span className="inline-flex items-center gap-1 font-medium text-[#0B1F3A]">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                {displayShift}
              </span>
            </div>

            <label className="hidden md:flex items-center gap-1.5 text-xs text-slate-500">
              <span>Role:</span>
              <select
                value={role}
                onChange={(e) => enterDemoRole(e.target.value as UserRole)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#0B1F3A] focus:border-[#1D4ED8] focus:outline-none"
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
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#F5C518] px-1 font-mono text-[10px] font-bold text-[#0B1F3A]">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              onClick={() => setView('profile')}
              aria-label="User Profile"
              title={user?.displayName || ROLE_LABELS[role]}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0B1F3A] cursor-pointer"
            >
              <UserCircle className="h-4 w-4 text-slate-500" />
              <span className="hidden lg:inline max-w-[100px] truncate">
                {user?.displayName?.split(' ')[0] || 'Admin'}
              </span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] flex-1 p-4 lg:p-6">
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
              ? 'border-blue-200 bg-blue-50 text-[#0B1F3A]'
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
