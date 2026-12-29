import React, { useState } from 'react';
import {
  Bell,
  CalendarPlus,
  Car,
  ChevronRight,
  ClipboardList,
  Clock,
  CreditCard,
  FileBarChart2,
  Home,
  LayoutDashboard,
  LogOut,
  Map,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  ScrollText,
  Settings,
  ShieldCheck,
  Smartphone,
  Truck,
  UserCircle,
  UserCog,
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
  company_admin: 'Operations Admin',
  vendor: 'Cab Vendor',
  driver: 'Driver',
  employee: 'Employee',
};

const VIEW_META: Record<AppView, { title: string; section?: string }> = {
  landing: { title: 'SmartCab' },
  super_admin: { title: 'Companies', section: 'Platform' },
  dashboard: { title: 'Dashboard', section: 'Operations' },
  create_roster: { title: 'Create Roster', section: 'Operations' },
  all_rosters: { title: 'All Rosters', section: 'Operations' },
  employees: { title: 'Employees', section: 'Directory' },
  add_employee: { title: 'Add Employee', section: 'Employees' },
  address_verification: { title: 'Address Verification', section: 'Employees' },
  import: { title: 'Create Roster', section: 'Operations' },
  smart_upload: { title: 'Create Roster', section: 'Operations' },
  offices: { title: 'Office Locations', section: 'Shift Management' },
  shifts: { title: 'Shift Management', section: 'Operations' },
  schedule: { title: 'Shift Management', section: 'Operations' },
  vendors: { title: 'Vendors', section: 'Fleet' },
  vehicles: { title: 'Vehicles', section: 'Fleet' },
  drivers: { title: 'Drivers', section: 'Fleet' },
  fleet: { title: 'Vehicles', section: 'Fleet' },
  optimizer: { title: 'Create Roster', section: 'Operations' },
  roster: { title: 'Routes & Map', section: 'Operations' },
  map: { title: 'Routes & Map', section: 'Operations' },
  employee_portal: { title: 'My Commute', section: 'Portal' },
  driver_portal: { title: 'My Trips', section: 'Portal' },
  vendor_portal: { title: 'Vendor Portal', section: 'Portal' },
  reports: { title: 'Reports', section: 'Analytics' },
  subscriptions: { title: 'Plans & Billing', section: 'Settings' },
  settings: { title: 'Settings', section: 'Configuration' },
  profile: { title: 'Account Profile', section: 'Settings' },
  notifications: { title: 'Notifications', section: 'Settings' },
  audit_logs: { title: 'Audit Logs', section: 'Settings' },
};

function isNavItemActive(itemId: AppView, currentView: AppView): boolean {
  if (itemId === currentView) return true;
  if (itemId === 'employees' && (currentView === 'add_employee' || currentView === 'address_verification')) return true;
  if (itemId === 'create_roster' && (currentView === 'smart_upload' || currentView === 'import' || currentView === 'optimizer')) return true;
  if (itemId === 'map' && currentView === 'roster') return true;
  if (itemId === 'vehicles' && (currentView === 'fleet' || currentView === 'vendors')) return true;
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
    setActiveRosterId,
    notifications,
    toast,
    dismissToast,
  } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [headerShiftId, setHeaderShiftId] = useState<string>('');

  const unreadCount = notifications.filter((n) => !n.read).length;
  const currentRoster = activeRoster || rosters[0] || null;
  const todayIso = new Date().toISOString().slice(0, 10);
  const displayDate = currentRoster?.rosterDate || todayIso;
  const activeMeta = VIEW_META[view] || { title: 'SmartCab' };

  const navByRole: Record<UserRole, NavGroup[]> = {
    super_admin: [
      {
        label: 'Platform',
        items: [
          { id: 'super_admin', label: 'Companies', icon: ShieldCheck },
          { id: 'subscriptions', label: 'Plans & Billing', icon: CreditCard },
          { id: 'reports', label: 'Reports', icon: FileBarChart2 },
          { id: 'audit_logs', label: 'Audit Logs', icon: ScrollText },
        ],
      },
      {
        label: 'Operations',
        items: [
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'create_roster', label: 'Create Roster', icon: CalendarPlus },
          { id: 'all_rosters', label: 'All Rosters', icon: ClipboardList },
          { id: 'employees', label: 'Employees', icon: Users },
          { id: 'map', label: 'Routes & Map', icon: Map },
        ],
      },
    ],
    company_admin: [
      {
        label: 'Operations',
        items: [
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'create_roster', label: 'Create Roster', icon: CalendarPlus },
          { id: 'all_rosters', label: 'All Rosters', icon: ClipboardList },
          { id: 'employees', label: 'Employees', icon: Users },
          { id: 'map', label: 'Routes & Map', icon: Map },
        ],
      },
      {
        label: 'Fleet & Config',
        items: [
          { id: 'vehicles', label: 'Vehicles', icon: Car },
          { id: 'drivers', label: 'Drivers', icon: UserCog },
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
          { id: 'vehicles', label: 'Vehicles', icon: Car },
          { id: 'drivers', label: 'Drivers', icon: UserCog },
          { id: 'map', label: 'Routes & Map', icon: Map },
          { id: 'reports', label: 'Reports', icon: FileBarChart2 },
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
    setMobileOpen(false);
  };

  const handleShiftSelect = (shiftId: string) => {
    setHeaderShiftId(shiftId);
    if (!shiftId) return;
    const match = rosters.find((r) => r.shiftId === shiftId);
    if (match) {
      setActiveRosterId(match.id);
    }
  };

  const selectedShiftId = headerShiftId || currentRoster?.shiftId || shifts[0]?.id || '';

  return (
    <div className="flex min-h-screen bg-[#F4F6F9] text-[#202B3C]">
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#101A2B]/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Left Navy Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col bg-[#17243A] text-white transition-all duration-200 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'w-[72px]' : 'w-[248px]'}`}
      >
        {/* Brand Header */}
        <div className={`flex h-16 items-center border-b border-white/10 ${collapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
          <button
            onClick={() => handleNav('dashboard')}
            title="SmartCab Dashboard"
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F4BC36] text-xs font-extrabold text-[#17243A]">
              SC
            </span>
            {!collapsed && (
              <div className="text-left leading-tight">
                <div
                  className="text-base font-extrabold tracking-tight text-white whitespace-nowrap"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  SmartCab
                </div>
                <div className="text-[10px] font-medium text-slate-400 whitespace-nowrap">
                  Fleet Operations
                </div>
              </div>
            )}
          </button>
          <button
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="rounded p-1.5 text-slate-300 hover:bg-white/10 hover:text-white lg:hidden cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5">
          {groups.map((group, gi) => (
            <div key={group.label || gi}>
              {group.label && !collapsed && (
                <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isNavItemActive(item.id, view);
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleNav(item.id)}
                      title={collapsed ? item.label : undefined}
                      className={`group flex w-full items-center rounded-lg text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        collapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2'
                      } ${
                        active
                          ? 'bg-[#F4BC36] font-semibold text-[#17243A]'
                          : 'font-medium text-slate-300 hover:bg-white/8 hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`h-[17px] w-[17px] shrink-0 ${
                          active ? 'text-[#17243A]' : 'text-slate-400 group-hover:text-white'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                      {!collapsed && item.id === 'notifications' && unreadCount > 0 && (
                        <span
                          className={`ml-auto rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                            active ? 'bg-[#17243A] text-white' : 'bg-[#F4BC36] text-[#17243A]'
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

        {/* Bottom Profile & Collapse */}
        <div className="border-t border-white/10 p-2.5 space-y-1">
          {!collapsed && (
            <div className="mb-1 rounded-lg bg-white/6 px-3 py-2">
              <div className="truncate text-xs font-semibold text-white">
                {user?.displayName || 'Transport Admin'}
              </div>
              <div className="truncate text-[11px] text-slate-400">
                {ROLE_LABELS[role]} · {activeCompany?.city || 'Mohali'}
              </div>
            </div>
          )}

          <button
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`hidden lg:flex w-full items-center rounded-lg py-2 text-xs font-medium text-slate-300 hover:bg-white/8 hover:text-white cursor-pointer ${
              collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            }`}
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            {!collapsed && <span>Collapse Menu</span>}
          </button>

          <button
            onClick={() => handleNav('landing')}
            title={collapsed ? 'Landing Page' : undefined}
            className={`flex w-full items-center rounded-lg py-2 text-xs font-medium text-slate-300 hover:bg-white/8 hover:text-white cursor-pointer ${
              collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            }`}
          >
            <Home className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Home Page</span>}
          </button>

          <button
            onClick={signOutUser}
            title={collapsed ? (user ? 'Sign Out' : 'Exit Workspace') : undefined}
            className={`flex w-full items-center rounded-lg py-2 text-xs font-medium text-slate-300 hover:bg-white/8 hover:text-white cursor-pointer ${
              collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>{user ? 'Sign Out' : 'Exit Workspace'}</span>}
          </button>
        </div>
      </aside>

      {/* Right Main Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#E3E8EF] bg-white px-4 lg:px-6">
          {/* Left: Mobile Trigger + Breadcrumbs + Title */}
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg p-2 text-[#697586] hover:bg-[#F4F6F9] hover:text-[#17243A] lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-medium text-[#697586]">
                <span className="truncate max-w-[200px]">{activeCompany?.name || 'SmartCab'}</span>
                {activeMeta.section && (
                  <>
                    <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" />
                    <span>{activeMeta.section}</span>
                  </>
                )}
              </div>
              <div className="truncate text-base font-bold text-[#17243A] leading-tight">
                {activeMeta.title}
              </div>
            </div>
          </div>

          {/* Right: Date, Shift Selector, Role Switcher, Notifications, Profile */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden xl:flex items-center gap-2 border-r border-[#E3E8EF] pr-3 text-xs text-[#697586]">
              <span className="font-mono tabular-nums font-medium text-[#202B3C]">{displayDate}</span>
              {isAdmin && shifts.length > 0 && (
                <select
                  aria-label="Active shift selector"
                  value={selectedShiftId}
                  onChange={(e) => handleShiftSelect(e.target.value)}
                  className="rounded-md border border-[#E3E8EF] bg-[#F4F6F9] px-2.5 py-1 text-xs font-medium text-[#202B3C] focus:border-[#17243A] focus:outline-none"
                >
                  {shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.startTime}–{s.endTime})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <select
              aria-label="Workspace role"
              value={role}
              onChange={(e) => enterDemoRole(e.target.value as UserRole)}
              className="hidden md:block rounded-md border border-[#E3E8EF] bg-white px-2.5 py-1.5 text-xs font-medium text-[#202B3C] focus:border-[#17243A] focus:outline-none"
            >
              <option value="company_admin">Company Admin</option>
              <option value="super_admin">Super Admin</option>
              <option value="vendor">Cab Vendor</option>
              <option value="driver">Driver</option>
              <option value="employee">Employee</option>
            </select>

            <button
              onClick={() => handleNav('notifications')}
              aria-label="Notifications"
              className="relative rounded-lg border border-[#E3E8EF] bg-white p-2 text-[#697586] hover:bg-[#F4F6F9] hover:text-[#17243A] cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#F4BC36] px-1 font-mono text-[10px] font-bold text-[#17243A]">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              onClick={() => handleNav('profile')}
              aria-label="User Profile"
              title={user?.displayName || ROLE_LABELS[role]}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E3E8EF] bg-white px-2.5 py-1.5 text-xs font-medium text-[#202B3C] hover:bg-[#F4F6F9] cursor-pointer"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#17243A] text-[10px] font-bold text-[#F4BC36]">
                {(user?.displayName || 'A').slice(0, 1).toUpperCase()}
              </span>
              <span className="hidden sm:inline max-w-[96px] truncate font-semibold">
                {user?.displayName?.split(' ')[0] || 'Admin'}
              </span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 lg:p-6">
          {children}
        </main>
      </div>

      {/* Inline Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-3 rounded-lg border px-4 py-3 text-xs font-semibold shadow-lg ${
            toast.type === 'error'
              ? 'border-[#D9534F] bg-[#FDF0F0] text-[#9E2A27]'
              : toast.type === 'info'
              ? 'border-[#168C83] bg-[#E9F6F5] text-[#0E5E58]'
              : 'border-[#17243A] bg-[#17243A] text-white'
          }`}
        >
          <span className="leading-snug">{toast.message}</span>
          <button
            onClick={dismissToast}
            aria-label="Dismiss"
            className="opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};
