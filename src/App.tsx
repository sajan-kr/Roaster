/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { AppProvider, useApp } from './context/AppContext.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { WorkspaceShell } from './components/WorkspaceShell.tsx';
import { DashboardView } from './components/views/DashboardView.tsx';
import { SuperAdminView } from './components/views/SuperAdminView.tsx';
import { EmployeesView } from './components/views/EmployeesView.tsx';
import { ImportView } from './components/views/ImportView.tsx';
import { OfficesView, ShiftsView } from './components/views/OfficesAndShiftsView.tsx';
import { DriversView, VehiclesView, VendorsView } from './components/views/FleetView.tsx';
import { OptimizerView } from './components/views/OptimizerView.tsx';
import { RosterView } from './components/views/RosterView.tsx';
import { MapExplorerView } from './components/views/MapExplorerView.tsx';
import {
  DriverPortalView,
  EmployeePortalView,
  VendorPortalView,
} from './components/views/PortalsView.tsx';
import { ReportsView } from './components/views/ReportsView.tsx';
import {
  AuditLogsView,
  NotificationsView,
  ProfileView,
  SettingsView,
  SubscriptionsView,
} from './components/views/AdminMiscViews.tsx';

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] p-6">
          <div className="max-w-md rounded-lg border border-red-200 bg-white p-6 text-center">
            <h1 className="text-lg font-bold text-[#0B1F3A]">Something went wrong</h1>
            <p className="mt-2 text-xs text-slate-600">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const AppRouter: React.FC = () => {
  const { view } = useApp();

  if (view === 'landing') {
    return <LandingPage />;
  }

  const renderView = () => {
    switch (view) {
      case 'super_admin':
        return <SuperAdminView />;
      case 'dashboard':
        return <DashboardView />;
      case 'employees':
        return <EmployeesView />;
      case 'import':
        return <ImportView />;
      case 'offices':
        return <OfficesView />;
      case 'shifts':
        return <ShiftsView />;
      case 'vendors':
        return <VendorsView />;
      case 'vehicles':
        return <VehiclesView />;
      case 'drivers':
        return <DriversView />;
      case 'optimizer':
        return <OptimizerView />;
      case 'roster':
        return <RosterView />;
      case 'map':
        return <MapExplorerView />;
      case 'employee_portal':
        return <EmployeePortalView />;
      case 'driver_portal':
        return <DriverPortalView />;
      case 'vendor_portal':
        return <VendorPortalView />;
      case 'reports':
        return <ReportsView />;
      case 'subscriptions':
        return <SubscriptionsView />;
      case 'settings':
        return <SettingsView />;
      case 'profile':
        return <ProfileView />;
      case 'notifications':
        return <NotificationsView />;
      case 'audit_logs':
        return <AuditLogsView />;
      default:
        return <DashboardView />;
    }
  };

  return <WorkspaceShell>{renderView()}</WorkspaceShell>;
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppRouter />
      </AppProvider>
    </ErrorBoundary>
  );
}
