/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { AppProvider, useApp } from './context/AppContext.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { WorkspaceShell } from './components/WorkspaceShell.tsx';
import { DashboardView } from './components/views/DashboardView.tsx';
import { CreateRosterView } from './components/views/CreateRosterView.tsx';
import { AllRostersView } from './components/views/AllRostersView.tsx';
import { SuperAdminView } from './components/views/SuperAdminView.tsx';
import { EmployeesView } from './components/views/EmployeesView.tsx';
import { AddressVerificationView } from './components/views/AddressVerificationView.tsx';
import {
  FleetHubView,
  RoutesAndMapView,
  SettingsHubView,
  ShiftScheduleHubView,
} from './components/views/HubViews.tsx';
import {
  DriverPortalView,
  EmployeePortalView,
  VendorPortalView,
} from './components/views/PortalsView.tsx';
import { ReportsView } from './components/views/ReportsView.tsx';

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
          <div className="max-w-md rounded-xl border border-[#D9534F]/30 bg-white p-6 text-center">
            <h1 className="text-lg font-bold text-[#17243A]">Something went wrong</h1>
            <p className="mt-2 text-xs text-[#697586]">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-[#F4BC36] px-4 py-2 text-xs font-bold text-[#17243A] hover:bg-[#E0A822] cursor-pointer"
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
      case 'create_roster':
        return <CreateRosterView initialInputTab="image" />;
      case 'all_rosters':
        return <AllRostersView />;
      case 'smart_upload':
        return <CreateRosterView initialInputTab="image" />;
      case 'import':
        return <CreateRosterView initialInputTab="spreadsheet" />;
      case 'optimizer':
        return <CreateRosterView initialInputTab="manual" />;
      case 'employees':
        return <EmployeesView key="employees" />;
      case 'add_employee':
        return <EmployeesView key="add_employee" initialAddOpen />;
      case 'address_verification':
        return <AddressVerificationView />;
      case 'map':
      case 'roster':
        return <RoutesAndMapView />;
      case 'fleet':
      case 'vehicles':
        return <FleetHubView key="vehicles" initialTab="vehicles" />;
      case 'drivers':
        return <FleetHubView key="drivers" initialTab="drivers" />;
      case 'vendors':
        return <FleetHubView key="vendors" initialTab="vendors" />;
      case 'schedule':
      case 'shifts':
        return <ShiftScheduleHubView key="shifts" initialTab="shifts" />;
      case 'offices':
        return <ShiftScheduleHubView key="offices" initialTab="offices" />;
      case 'employee_portal':
        return <EmployeePortalView />;
      case 'driver_portal':
        return <DriverPortalView />;
      case 'vendor_portal':
        return <VendorPortalView />;
      case 'reports':
        return <ReportsView />;
      case 'settings':
        return <SettingsHubView initialTab="company" />;
      case 'subscriptions':
        return <SettingsHubView initialTab="billing" />;
      case 'notifications':
        return <SettingsHubView initialTab="notifications" />;
      case 'audit_logs':
        return <SettingsHubView initialTab="audit" />;
      case 'profile':
        return <SettingsHubView initialTab="profile" />;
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
