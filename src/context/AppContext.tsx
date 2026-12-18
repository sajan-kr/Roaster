import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import {
  auth,
  db,
  signInWithGoogle,
  logOut,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase.ts';
import {
  DEMO_COMPANY_ID,
  SUBSCRIPTION_PLANS,
  buildDemoSeedState,
} from '../lib/demoData.ts';
import type {
  AppNotification,
  AppView,
  AuditLog,
  Company,
  Complaint,
  Driver,
  EmployeeFull,
  IntegrationStatus,
  Office,
  Roster,
  Shift,
  SubscriptionPlan,
  SupportRequest,
  UserRole,
  Vehicle,
  Vendor,
} from '../lib/types.ts';

interface AppContextValue {
  view: AppView;
  setView: (v: AppView) => void;
  authReady: boolean;
  user: User | null;
  role: UserRole;
  setRole: (r: UserRole) => void;
  isDemoMode: boolean;
  activeCompanyId: string;
  setActiveCompanyId: (id: string) => void;
  signInGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  enterDemoRole: (r: UserRole, targetView?: AppView) => void;
  authError: string | null;
  clearAuthError: () => void;
  integrations: IntegrationStatus;

  // Data collections
  plans: SubscriptionPlan[];
  companies: Company[];
  activeCompany: Company | undefined;
  offices: Office[];
  shifts: Shift[];
  vendors: Vendor[];
  drivers: Driver[];
  vehicles: Vehicle[];
  employees: EmployeeFull[];
  rosters: Roster[];
  activeRosterId: string | null;
  setActiveRosterId: (id: string | null) => void;
  activeRoster: Roster | undefined;
  complaints: Complaint[];
  notifications: AppNotification[];
  auditLogs: AuditLog[];
  supportRequests: SupportRequest[];

  // Toast feedback
  toast: { message: string; type: 'success' | 'error' | 'info' } | null;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  dismissToast: () => void;

  // Mutations
  addAudit: (action: string, target: string, details?: string) => void;
  addNotification: (title: string, message: string, category: AppNotification['category']) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;

  registerCompany: (c: Omit<Company, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt' | 'optimizationsUsed'>) => Company;
  updateCompanyStatus: (id: string, status: Company['status']) => void;
  updateCompanyPlan: (id: string, planId: string) => void;
  updateCompanySettings: (id: string, patch: Partial<Company>) => void;
  updatePlan: (plan: SubscriptionPlan) => void;
  resolveSupportRequest: (id: string) => void;

  upsertOffice: (o: Office) => void;
  deleteOffice: (id: string) => void;
  upsertShift: (s: Shift) => void;
  deleteShift: (id: string) => void;
  upsertVendor: (v: Vendor) => void;
  deleteVendor: (id: string) => void;
  upsertVehicle: (v: Vehicle) => void;
  deleteVehicle: (id: string) => void;
  upsertDriver: (d: Driver) => void;
  deleteDriver: (id: string) => void;
  upsertEmployee: (e: EmployeeFull) => void;
  bulkAddEmployees: (list: EmployeeFull[]) => void;
  deleteEmployee: (id: string) => void;
  bulkUpdateEmployeeShift: (ids: string[], shiftId: string) => void;

  saveRoster: (r: Roster) => void;
  updateRosterStatus: (id: string, status: Roster['status']) => void;
  replaceVehicleInRoster: (rosterId: string, routeId: string, newVehicleId: string) => void;
  moveEmployeeBetweenCabs: (rosterId: string, employeeId: string, fromRouteId: string, toRouteId: string) => void;
  reorderStopInRoute: (rosterId: string, routeId: string, employeeId: string, direction: 'up' | 'down') => void;
  updateStopPickupStatus: (rosterId: string, routeId: string, employeeId: string, status: Roster['routes'][0]['stops'][0]['pickupStatus']) => void;
  completeTrip: (rosterId: string, routeId: string) => void;

  addComplaint: (c: Omit<Complaint, 'id' | 'companyId' | 'createdAt' | 'createdByUid' | 'status'>) => void;
  updateComplaintStatus: (id: string, status: Complaint['status'], resolutionNote?: string) => void;

  selectedEmployeePortalId: string;
  setSelectedEmployeePortalId: (id: string) => void;
  selectedDriverPortalId: string;
  setSelectedDriverPortalId: (id: string) => void;
  selectedVendorPortalId: string;
  setSelectedVendorPortalId: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const seed = React.useMemo(() => buildDemoSeedState(), []);

  const [view, setView] = useState<AppView>('landing');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole>('company_admin');
  const [isDemoMode, setIsDemoMode] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const [plans, setPlans] = useState<SubscriptionPlan[]>(SUBSCRIPTION_PLANS);
  const [companies, setCompanies] = useState<Company[]>(seed.companies);
  const [activeCompanyId, setActiveCompanyId] = useState<string>(DEMO_COMPANY_ID);
  const [offices, setOffices] = useState<Office[]>(seed.offices);
  const [shifts, setShifts] = useState<Shift[]>(seed.shifts);
  const [vendors, setVendors] = useState<Vendor[]>(seed.vendors);
  const [drivers, setDrivers] = useState<Driver[]>(seed.drivers);
  const [vehicles, setVehicles] = useState<Vehicle[]>(seed.vehicles);
  const [employees, setEmployees] = useState<EmployeeFull[]>(seed.employees);
  const [rosters, setRosters] = useState<Roster[]>([]);
  const [activeRosterId, setActiveRosterId] = useState<string | null>(null);
  const [complaints, setComplaints] = useState<Complaint[]>(seed.complaints);
  const [notifications, setNotifications] = useState<AppNotification[]>(seed.notifications);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(seed.auditLogs);
  const [supportRequests, setSupportRequests] = useState<SupportRequest[]>(seed.supportRequests);

  const [selectedEmployeePortalId, setSelectedEmployeePortalId] = useState<string>(seed.employees[0]?.id || '');
  const [selectedDriverPortalId, setSelectedDriverPortalId] = useState<string>(seed.drivers[0]?.id || '');
  const [selectedVendorPortalId, setSelectedVendorPortalId] = useState<string>(seed.vendors[0]?.id || '');

  const [integrations, setIntegrations] = useState<IntegrationStatus>({
    routingProvider: 'OSRM (OpenStreetMap Real Road Network)',
    googleMapsConfigured: false,
    mapboxConfigured: false,
    orToolsConfigured: false,
    paymentsConfigured: false,
    emailConfigured: false,
    whatsappConfigured: false,
  });

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4200);
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data: IntegrationStatus) => {
        if (data && data.routingProvider) setIntegrations(data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
      if (fbUser) {
        setIsDemoMode(false);
        const isSuper = fbUser.emailVerified && fbUser.email === 'sajan@purplehires.com';
        try {
          const userRef = doc(db, 'users', fbUser.uid);
          const snap = await getDoc(userRef);
          if (snap.exists()) {
            const data = snap.data() as { role?: UserRole; companyId?: string };
            if (data.role) setRole(isSuper ? 'super_admin' : data.role);
            if (data.companyId) setActiveCompanyId(data.companyId);
          } else {
            const initialRole: UserRole = isSuper ? 'super_admin' : 'company_admin';
            await setDoc(userRef, {
              uid: fbUser.uid,
              email: fbUser.email || '',
              displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'User',
              role: initialRole,
              companyId: DEMO_COMPANY_ID,
              updatedAt: new Date().toISOString(),
            });
            setRole(initialRole);
          }
        } catch (err) {
          // Surface structured context if permission error occurs while keeping session usable
          console.warn('User profile sync note:', err);
          if (isSuper) setRole('super_admin');
        }
      }
    });
    return unsub;
  }, []);

  const actorEmail = user?.email || `demo-${role}@smartcab.local`;

  const addAudit = useCallback(
    (action: string, target: string, details?: string) => {
      const entry: AuditLog = {
        id: `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        companyId: activeCompanyId,
        actorEmail,
        action,
        target,
        details,
        createdAt: new Date().toISOString(),
      };
      setAuditLogs((prev) => [entry, ...prev].slice(0, 200));
    },
    [activeCompanyId, actorEmail]
  );

  const addNotification = useCallback(
    (title: string, message: string, category: AppNotification['category']) => {
      const item: AppNotification = {
        id: `ntf-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        companyId: activeCompanyId,
        title,
        message,
        category,
        read: false,
        createdAt: new Date().toISOString(),
      };
      setNotifications((prev) => [item, ...prev].slice(0, 100));
    },
    [activeCompanyId]
  );

  const signInGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const res = await signInWithGoogle();
      setIsDemoMode(false);
      const isSuper = res.user.emailVerified && res.user.email === 'sajan@purplehires.com';
      setRole(isSuper ? 'super_admin' : 'company_admin');
      setView(isSuper ? 'super_admin' : 'dashboard');
      showToast(`Signed in as ${res.user.email}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in with Google.';
      setAuthError(msg);
      showToast('Sign-in was canceled or blocked. Please try again.', 'error');
    }
  }, [showToast]);

  const signOutUser = useCallback(async () => {
    try {
      if (user) {
        await logOut();
      }
      setIsDemoMode(true);
      setView('landing');
      showToast('Signed out.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'auth');
    }
  }, [user, showToast]);

  const enterDemoRole = useCallback((r: UserRole, targetView?: AppView) => {
    setIsDemoMode(true);
    setRole(r);
    if (targetView) {
      setView(targetView);
    } else {
      const defaultViews: Record<UserRole, AppView> = {
        super_admin: 'super_admin',
        company_admin: 'dashboard',
        vendor: 'vendor_portal',
        driver: 'driver_portal',
        employee: 'employee_portal',
      };
      setView(defaultViews[r]);
    }
  }, []);

  const markNotificationRead = (id: string) =>
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));

  const markAllNotificationsRead = () =>
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));

  const registerCompany: AppContextValue['registerCompany'] = (c) => {
    const now = new Date().toISOString();
    const created: Company = {
      ...c,
      id: `cmp-${Date.now()}`,
      ownerUid: user?.uid || 'demo-owner',
      optimizationsUsed: 0,
      createdAt: now,
      updatedAt: now,
    };
    setCompanies((prev) => [created, ...prev]);
    addAudit('company.registered', created.name, `Plan: ${created.planId}`);
    addNotification('New company registered', `${created.name} is awaiting onboarding review.`, 'system');
    showToast(`Registered ${created.name}`);
    return created;
  };

  const updateCompanyStatus = (id: string, status: Company['status']) => {
    setCompanies((prev) =>
      prev.map((c) => (c.id === id ? { ...c, status, updatedAt: new Date().toISOString() } : c))
    );
    addAudit('company.status_changed', id, `New status: ${status}`);
    showToast(`Company status updated to ${status}`);
  };

  const updateCompanyPlan = (id: string, planId: string) => {
    setCompanies((prev) =>
      prev.map((c) => (c.id === id ? { ...c, planId, updatedAt: new Date().toISOString() } : c))
    );
    addAudit('company.plan_updated', id, `Assigned plan: ${planId}`);
    showToast('Company subscription plan updated.');
  };

  const updateCompanySettings = (id: string, patch: Partial<Company>) => {
    setCompanies((prev) =>
      prev.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c))
    );
    addAudit('company.settings_updated', id);
    showToast('Company settings saved.');
  };

  const updatePlan = (plan: SubscriptionPlan) => {
    setPlans((prev) => prev.map((p) => (p.id === plan.id ? plan : p)));
    addAudit('plan.updated', plan.name);
    showToast(`Updated ${plan.name} limits.`);
  };

  const resolveSupportRequest = (id: string) => {
    setSupportRequests((prev) => prev.map((r) => (r.id === id ? { ...r, status: 'resolved' } : r)));
    addAudit('support.resolved', id);
    showToast('Support request marked resolved.');
  };

  const upsertOffice = (o: Office) => {
    setOffices((prev) => (prev.some((x) => x.id === o.id) ? prev.map((x) => (x.id === o.id ? o : x)) : [o, ...prev]));
    addAudit('office.saved', o.name);
    showToast(`Saved office ${o.name}`);
  };

  const deleteOffice = (id: string) => {
    setOffices((prev) => prev.filter((x) => x.id !== id));
    addAudit('office.deleted', id);
    showToast('Office removed.');
  };

  const upsertShift = (s: Shift) => {
    setShifts((prev) => (prev.some((x) => x.id === s.id) ? prev.map((x) => (x.id === s.id ? s : x)) : [s, ...prev]));
    addAudit('shift.saved', s.name, s.crossesMidnight ? 'Crosses midnight' : 'Same day');
    showToast(`Saved shift ${s.name}`);
  };

  const deleteShift = (id: string) => {
    setShifts((prev) => prev.filter((x) => x.id !== id));
    addAudit('shift.deleted', id);
    showToast('Shift removed.');
  };

  const upsertVendor = (v: Vendor) => {
    setVendors((prev) => (prev.some((x) => x.id === v.id) ? prev.map((x) => (x.id === v.id ? v : x)) : [v, ...prev]));
    addAudit('vendor.saved', v.name);
    showToast(`Saved vendor ${v.name}`);
  };

  const deleteVendor = (id: string) => {
    setVendors((prev) => prev.filter((x) => x.id !== id));
    addAudit('vendor.deleted', id);
    showToast('Vendor removed.');
  };

  const upsertVehicle = (v: Vehicle) => {
    setVehicles((prev) => (prev.some((x) => x.id === v.id) ? prev.map((x) => (x.id === v.id ? v : x)) : [v, ...prev]));
    addAudit('vehicle.saved', v.vehicleNumber);
    showToast(`Saved vehicle ${v.vehicleNumber}`);
  };

  const deleteVehicle = (id: string) => {
    setVehicles((prev) => prev.filter((x) => x.id !== id));
    addAudit('vehicle.deleted', id);
    showToast('Vehicle removed.');
  };

  const upsertDriver = (d: Driver) => {
    setDrivers((prev) => (prev.some((x) => x.id === d.id) ? prev.map((x) => (x.id === d.id ? d : x)) : [d, ...prev]));
    addAudit('driver.saved', d.name);
    showToast(`Saved driver ${d.name}`);
  };

  const deleteDriver = (id: string) => {
    setDrivers((prev) => prev.filter((x) => x.id !== id));
    addAudit('driver.deleted', id);
    showToast('Driver removed.');
  };

  const upsertEmployee = (e: EmployeeFull) => {
    setEmployees((prev) => (prev.some((x) => x.id === e.id) ? prev.map((x) => (x.id === e.id ? e : x)) : [e, ...prev]));
    addAudit('employee.saved', e.employeeCode, e.name);
    showToast(`Saved employee ${e.name}`);
  };

  const bulkAddEmployees = (list: EmployeeFull[]) => {
    setEmployees((prev) => {
      const existingCodes = new Set(prev.map((e) => e.employeeCode.toLowerCase()));
      const fresh = list.filter((e) => !existingCodes.has(e.employeeCode.toLowerCase()));
      return [...fresh, ...prev];
    });
    addAudit('employee.bulk_import', `${list.length} records`);
    addNotification('Employee import completed', `Imported ${list.length} records into active workspace.`, 'system');
    showToast(`Imported ${list.length} employees.`);
  };

  const deleteEmployee = (id: string) => {
    setEmployees((prev) => prev.filter((x) => x.id !== id));
    addAudit('employee.deleted', id);
    showToast('Employee removed.');
  };

  const bulkUpdateEmployeeShift = (ids: string[], shiftId: string) => {
    const idSet = new Set(ids);
    setEmployees((prev) => prev.map((e) => (idSet.has(e.id) ? { ...e, shiftId } : e)));
    addAudit('employee.bulk_shift_update', `${ids.length} employees`, `Shift: ${shiftId}`);
    showToast(`Updated shift for ${ids.length} employees.`);
  };

  const saveRoster = (r: Roster) => {
    setRosters((prev) => {
      const exists = prev.some((x) => x.id === r.id);
      return exists ? prev.map((x) => (x.id === r.id ? r : x)) : [r, ...prev];
    });
    setActiveRosterId(r.id);
    setCompanies((prev) =>
      prev.map((c) => (c.id === activeCompanyId ? { ...c, optimizationsUsed: c.optimizationsUsed + 1 } : c))
    );
    addAudit('roster.generated', `${r.rosterDate} · ${r.shiftName}`, `${r.assignedEmployees}/${r.totalEmployees} assigned, ${r.routes.length} cabs`);
    addNotification('Roster generated', `${r.shiftName} (${r.rosterDate}) allocated ${r.assignedEmployees} employees across ${r.routes.length} cabs.`, 'roster');
    showToast(`Roster generated: ${r.assignedEmployees} assigned across ${r.routes.length} cabs.`);
  };

  const updateRosterStatus = (id: string, status: Roster['status']) => {
    const now = new Date().toISOString();
    setRosters((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              status,
              updatedAt: now,
              approvedBy: status === 'approved' ? actorEmail : r.approvedBy,
              lockedAt: status === 'locked' ? now : r.lockedAt,
            }
          : r
      )
    );
    addAudit(`roster.${status}`, id);
    addNotification(`Roster ${status}`, `Roster ${id} is now ${status}.`, 'roster');
    showToast(`Roster marked ${status}.`);
  };

  const replaceVehicleInRoster = (rosterId: string, routeId: string, newVehicleId: string) => {
    const newVeh = vehicles.find((v) => v.id === newVehicleId);
    if (!newVeh) return;
    const newDriver = drivers.find((d) => d.id === newVeh.assignedDriverId) || drivers.find((d) => d.vendorId === newVeh.vendorId);
    const newVendor = vendors.find((v) => v.id === newVeh.vendorId);

    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        return {
          ...r,
          updatedAt: new Date().toISOString(),
          routes: r.routes.map((rt) => {
            if (rt.id !== routeId) return rt;
            if (newVeh.capacity < rt.stops.length) {
              showToast(`Cannot replace: ${newVeh.vehicleNumber} seats ${newVeh.capacity}, route has ${rt.stops.length} passengers.`, 'error');
              return rt;
            }
            return {
              ...rt,
              vehicleId: newVeh.id,
              vehicleNumber: newVeh.vehicleNumber,
              vehicleType: newVeh.vehicleType,
              capacity: newVeh.capacity,
              vendorId: newVeh.vendorId,
              vendorName: newVendor?.name || rt.vendorName,
              driverId: newDriver?.id || rt.driverId,
              driverName: newDriver?.name || rt.driverName,
              driverPhone: newDriver?.phone || rt.driverPhone,
              utilizationPercent: Math.round((rt.stops.length / Math.max(1, newVeh.capacity)) * 100),
            };
          }),
        };
      })
    );
    addAudit('roster.vehicle_replaced', routeId, `Replaced with ${newVeh.vehicleNumber}`);
    addNotification('Vehicle replaced', `${newVeh.vehicleNumber} assigned to route.`, 'fleet');
  };

  const moveEmployeeBetweenCabs = (
    rosterId: string,
    employeeId: string,
    fromRouteId: string,
    toRouteId: string
  ) => {
    if (fromRouteId === toRouteId) return;
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        const fromRt = r.routes.find((rt) => rt.id === fromRouteId);
        const toRt = r.routes.find((rt) => rt.id === toRouteId);
        if (!fromRt || !toRt) return r;
        if (toRt.stops.length >= toRt.capacity) {
          showToast(`${toRt.routeLabel} is already at full capacity (${toRt.capacity}).`, 'error');
          return r;
        }
        const stop = fromRt.stops.find((s) => s.employeeId === employeeId);
        if (!stop) return r;
        return {
          ...r,
          updatedAt: new Date().toISOString(),
          routes: r.routes.map((rt) => {
            if (rt.id === fromRouteId) {
              const stops = rt.stops
                .filter((s) => s.employeeId !== employeeId)
                .map((s, idx) => ({ ...s, sequence: idx + 1 }));
              return { ...rt, stops, utilizationPercent: Math.round((stops.length / rt.capacity) * 100) };
            }
            if (rt.id === toRouteId) {
              const stops = [...rt.stops, { ...stop, sequence: rt.stops.length + 1 }];
              return { ...rt, stops, utilizationPercent: Math.round((stops.length / rt.capacity) * 100) };
            }
            return rt;
          }),
        };
      })
    );
    addAudit('roster.employee_moved', employeeId, `From ${fromRouteId} to ${toRouteId}`);
    showToast('Employee moved. Click Recalculate to update road ETAs & polylines.', 'info');
  };

  const reorderStopInRoute = (
    rosterId: string,
    routeId: string,
    employeeId: string,
    direction: 'up' | 'down'
  ) => {
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        return {
          ...r,
          updatedAt: new Date().toISOString(),
          routes: r.routes.map((rt) => {
            if (rt.id !== routeId) return rt;
            const idx = rt.stops.findIndex((s) => s.employeeId === employeeId);
            if (idx < 0) return rt;
            const target = direction === 'up' ? idx - 1 : idx + 1;
            if (target < 0 || target >= rt.stops.length) return rt;
            const next = [...rt.stops];
            const tmp = next[idx];
            next[idx] = next[target];
            next[target] = tmp;
            return {
              ...rt,
              stops: next.map((s, i) => ({ ...s, sequence: i + 1 })),
            };
          }),
        };
      })
    );
  };

  const updateStopPickupStatus = (
    rosterId: string,
    routeId: string,
    employeeId: string,
    status: Roster['routes'][0]['stops'][0]['pickupStatus']
  ) => {
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        return {
          ...r,
          routes: r.routes.map((rt) => {
            if (rt.id !== routeId) return rt;
            return {
              ...rt,
              tripStatus: 'in_progress',
              stops: rt.stops.map((s) => (s.employeeId === employeeId ? { ...s, pickupStatus: status } : s)),
            };
          }),
        };
      })
    );
    addAudit('trip.stop_status', employeeId, `Status: ${status}`);
    addNotification('Stop status updated', `Passenger stop marked ${status.replace('_', ' ')}.`, 'trip');
  };

  const completeTrip = (rosterId: string, routeId: string) => {
    setRosters((prev) =>
      prev.map((r) =>
        r.id !== rosterId
          ? r
          : {
              ...r,
              routes: r.routes.map((rt) => (rt.id === routeId ? { ...rt, tripStatus: 'completed' } : rt)),
            }
      )
    );
    addAudit('trip.completed', routeId);
    addNotification('Trip completed', `Route ${routeId} marked completed by driver.`, 'trip');
    showToast('Trip marked completed.');
  };

  const addComplaint: AppContextValue['addComplaint'] = (c) => {
    const item: Complaint = {
      ...c,
      id: `cmp-${Date.now()}`,
      companyId: activeCompanyId,
      status: 'open',
      createdByUid: user?.uid || `demo-${role}`,
      createdAt: new Date().toISOString(),
    };
    setComplaints((prev) => [item, ...prev]);
    addAudit('complaint.created', item.type, item.summary.slice(0, 80));
    addNotification('New transportation request', item.summary, 'complaint');
    showToast('Request submitted to transport desk.');
  };

  const updateComplaintStatus = (id: string, status: Complaint['status'], resolutionNote?: string) => {
    setComplaints((prev) => prev.map((c) => (c.id === id ? { ...c, status, resolutionNote } : c)));
    addAudit('complaint.updated', id, `Status: ${status}`);
    showToast(`Request marked ${status}.`);
  };

  const activeCompany = companies.find((c) => c.id === activeCompanyId) || companies[0];
  const activeRoster = rosters.find((r) => r.id === activeRosterId) || rosters[0];

  return (
    <AppContext.Provider
      value={{
        view,
        setView,
        authReady,
        user,
        role,
        setRole,
        isDemoMode,
        activeCompanyId,
        setActiveCompanyId,
        signInGoogle,
        signOutUser,
        enterDemoRole,
        authError,
        clearAuthError: () => setAuthError(null),
        integrations,
        plans,
        companies,
        activeCompany,
        offices: offices.filter((o) => o.companyId === activeCompanyId),
        shifts: shifts.filter((s) => s.companyId === activeCompanyId),
        vendors: vendors.filter((v) => v.companyId === activeCompanyId),
        drivers: drivers.filter((d) => d.companyId === activeCompanyId),
        vehicles: vehicles.filter((v) => v.companyId === activeCompanyId),
        employees: employees.filter((e) => e.companyId === activeCompanyId),
        rosters: rosters.filter((r) => r.companyId === activeCompanyId),
        activeRosterId,
        setActiveRosterId,
        activeRoster,
        complaints: complaints.filter((c) => c.companyId === activeCompanyId),
        notifications: notifications.filter((n) => n.companyId === activeCompanyId),
        auditLogs: auditLogs.filter((a) => a.companyId === activeCompanyId),
        supportRequests,
        toast,
        showToast,
        dismissToast,
        addAudit,
        addNotification,
        markNotificationRead,
        markAllNotificationsRead,
        registerCompany,
        updateCompanyStatus,
        updateCompanyPlan,
        updateCompanySettings,
        updatePlan,
        resolveSupportRequest,
        upsertOffice,
        deleteOffice,
        upsertShift,
        deleteShift,
        upsertVendor,
        deleteVendor,
        upsertVehicle,
        deleteVehicle,
        upsertDriver,
        deleteDriver,
        upsertEmployee,
        bulkAddEmployees,
        deleteEmployee,
        bulkUpdateEmployeeShift,
        saveRoster,
        updateRosterStatus,
        replaceVehicleInRoster,
        moveEmployeeBetweenCabs,
        reorderStopInRoute,
        updateStopPickupStatus,
        completeTrip,
        addComplaint,
        updateComplaintStatus,
        selectedEmployeePortalId,
        setSelectedEmployeePortalId,
        selectedDriverPortalId,
        setSelectedDriverPortalId,
        selectedVendorPortalId,
        setSelectedVendorPortalId,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
