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
import { SUBSCRIPTION_PLANS } from '../lib/demoData.ts';
import { TRANSLATIONS, type AppLanguage, type TranslationMap } from '../lib/i18n.ts';
import { apiFetch as clientApiFetch, apiUrl } from '../lib/apiClient.ts';
import {
  computeRosterPolicySummary,
  computeRouteDropPolicyMeta,
  resolveEmployeeDropPriority,
} from '../lib/addressRouting.ts';
import type {
  AppNotification,
  AppView,
  AuditLog,
  CabCategoryName,
  Company,
  Complaint,
  DocumentUploadRecord,
  Driver,
  EmployeeDropPriorityOverride,
  EmployeeFull,
  IntegrationStatus,
  Office,
  Roster,
  RouteSortMode,
  Shift,
  SubscriptionPlan,
  SupportRequest,
  UserRole,
  Vehicle,
  Vendor,
} from '../lib/types.ts';

export interface VerifySavePayloadItem {
  tempId?: string;
  employeeCode?: string;
  name: string;
  phone?: string;
  alternateMobile?: string;
  email?: string;
  addressLine: string;
  houseNumber?: string;
  street?: string;
  sector?: string;
  district?: string;
  city: string;
  state?: string;
  pinCode?: string;
  serviceType?: 'pickup' | 'drop' | 'both';
  lat?: number;
  lng?: number;
  verificationStatus?: EmployeeFull['verificationStatus'];
  verificationReason?: string;
  verificationConfidence?: 'high' | 'medium' | 'low';
  geocodePrecision?: EmployeeFull['geocodePrecision'];
  pinCodeStatus?: EmployeeFull['pinCodeStatus'];
  verificationProvider?: string;
  verifiedDisplayName?: string;
  sourceFileName?: string;
}

export interface VerifySaveResponse {
  saved: EmployeeFull[];
  savedIds: string[];
  failed: { tempId?: string; employeeCode: string; name: string; reason: string }[];
  duplicates: { tempId?: string; employeeCode: string; name: string; existingId: string; reason: string }[];
}

interface AppContextValue {
  view: AppView;
  setView: (v: AppView) => void;
  authReady: boolean;
  dbLoading: boolean;
  dbError: string | null;
  refreshWorkspace: (targetCompanyId?: string) => Promise<void>;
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
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  t: TranslationMap;

  // Data collections (loaded from real SQLite backend)
  plans: SubscriptionPlan[];
  companies: Company[];
  activeCompany: Company | undefined;
  offices: Office[];
  shifts: Shift[];
  vendors: Vendor[];
  drivers: Driver[];
  vehicles: Vehicle[];
  employees: EmployeeFull[];
  deletedEmployees: EmployeeFull[];
  rosters: Roster[];
  activeRosterId: string | null;
  setActiveRosterId: (id: string | null) => void;
  activeRoster: Roster | undefined;
  complaints: Complaint[];
  notifications: AppNotification[];
  auditLogs: AuditLog[];
  supportRequests: SupportRequest[];
  documentUploads: DocumentUploadRecord[];

  // Toast feedback
  toast: { message: string; type: 'success' | 'error' | 'info' } | null;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  dismissToast: () => void;

  // Mutations (persisted to SQLite backend)
  addAudit: (action: string, target: string, details?: string) => void;
  addNotification: (title: string, message: string, category: AppNotification['category']) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;

  registerCompany: (c: Omit<Company, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt' | 'optimizationsUsed'>) => Promise<Company>;
  updateCompanyStatus: (id: string, status: Company['status']) => void;
  updateCompanyPlan: (id: string, planId: string) => void;
  updateCompanySettings: (id: string, patch: Partial<Company>) => void;
  updatePlan: (plan: SubscriptionPlan) => void;
  resolveSupportRequest: (id: string) => void;

  upsertOffice: (o: Office) => Promise<Office>;
  deleteOffice: (id: string) => Promise<void>;
  upsertShift: (s: Shift) => Promise<Shift>;
  deleteShift: (id: string) => Promise<void>;
  upsertVendor: (v: Vendor) => Promise<Vendor>;
  deleteVendor: (id: string) => Promise<void>;
  upsertVehicle: (v: Vehicle) => Promise<Vehicle>;
  deleteVehicle: (id: string) => Promise<void>;
  upsertDriver: (d: Driver) => Promise<Driver>;
  deleteDriver: (id: string) => Promise<void>;
  upsertEmployee: (e: EmployeeFull) => Promise<{ ok: true; employee: EmployeeFull } | { ok: false; error: string }>;
  saveVerifiedEmployees: (
    officeId: string,
    shiftId: string,
    records: VerifySavePayloadItem[],
    allowUpdateExisting?: boolean
  ) => Promise<VerifySaveResponse>;
  bulkAddEmployees: (list: EmployeeFull[]) => Promise<VerifySaveResponse>;
  deleteEmployee: (id: string) => Promise<boolean>;
  restoreEmployee: (id: string) => Promise<boolean>;
  bulkUpdateEmployeeShift: (ids: string[], shiftId: string) => Promise<void>;
  bulkUpdateEmployeeGender: (
    updates: Array<{ id: string; gender?: EmployeeFull['gender']; dropPriority?: EmployeeDropPriorityOverride }>
  ) => Promise<number>;

  saveRoster: (r: Roster) => Promise<Roster>;
  deleteRoster: (id: string) => Promise<boolean>;
  duplicateRoster: (id: string) => Promise<Roster | null>;
  hydratePersistedRoster: (r: Roster) => void;
  updateRosterStatus: (id: string, status: Roster['status']) => Promise<void>;
  replaceVehicleInRoster: (rosterId: string, routeId: string, newVehicleId: string) => void;
  overrideCabTypeInRoster: (rosterId: string, routeId: string, cabLabel: CabCategoryName) => void;
  moveEmployeeBetweenCabs: (rosterId: string, employeeId: string, fromRouteId: string, toRouteId: string) => void;
  removeEmployeeFromRoute: (rosterId: string, routeId: string, employeeId: string) => void;
  addEmployeeToRoute: (rosterId: string, routeId: string, employeeId: string) => void;
  deleteRouteFromRoster: (rosterId: string, routeId: string) => void;
  reorderStopInRoute: (rosterId: string, routeId: string, employeeId: string, direction: 'up' | 'down') => void;
  moveStopToPositionInRoute: (rosterId: string, routeId: string, draggedEmployeeId: string, targetEmployeeId: string) => void;
  restoreOptimizedOrder: (rosterId: string, routeId: string) => void;
  updateStopDropPriority: (
    rosterId: string,
    routeId: string,
    employeeId: string,
    gender: EmployeeFull['gender'],
    dropPriority?: EmployeeDropPriorityOverride
  ) => Promise<void>;
  sortRosterRoutes: (
    rosterId: string,
    sortMode: Exclude<RouteSortMode, 'manual'>,
    routeId?: string,
    force?: boolean
  ) => Promise<{
    requiresConfirmOverwrite?: boolean;
    message?: string;
    manualRouteNames?: string[];
    roster?: Roster;
  }>;
  recalculateRouteSequence: (
    rosterId: string,
    routeId?: string,
    force?: boolean
  ) => Promise<{ roster: Roster; recalculatedRouteIds: string[]; skippedManualRouteIds: string[] }>;
  changeRouteCapacity: (
    rosterId: string,
    routeId: string,
    newSeats: 4 | 6,
    autoSplit?: boolean
  ) => Promise<{
    requiresSplitConfirmation?: boolean;
    message?: string;
    currentCount?: number;
    proposedSplitSizes?: number[];
    roster?: Roster;
    split?: boolean;
  }>;
  applyRosterSnapshot: (snapshot: Roster) => void;
  updateStopPickupStatus: (rosterId: string, routeId: string, employeeId: string, status: Roster['routes'][0]['stops'][0]['pickupStatus']) => void;
  startTrip: (rosterId: string, routeId: string) => void;
  completeTrip: (rosterId: string, routeId: string) => void;

  addComplaint: (c: Omit<Complaint, 'id' | 'companyId' | 'createdAt' | 'createdByUid' | 'status'>) => void;
  updateComplaintStatus: (id: string, status: Complaint['status'], resolutionNote?: string) => void;

  addDocumentUpload: (record: Omit<DocumentUploadRecord, 'id' | 'companyId' | 'uploadedAt' | 'uploadedBy'>) => DocumentUploadRecord;
  updateDocumentUpload: (id: string, patch: Partial<DocumentUploadRecord>) => void;
  deleteDocumentUpload: (id: string) => void;

  selectedEmployeePortalId: string;
  setSelectedEmployeePortalId: (id: string) => void;
  selectedDriverPortalId: string;
  setSelectedDriverPortalId: (id: string) => void;
  selectedVendorPortalId: string;
  setSelectedVendorPortalId: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);
const ACTIVE_COMPANY_STORAGE_KEY = 'smartcab_active_company_id';

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [view, setView] = useState<AppView>('landing');
  const [authReady, setAuthReady] = useState(false);
  const [dbLoading, setDbLoading] = useState(true);
  const [dbError, setDbError] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole>('company_admin');
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [plans, setPlans] = useState<SubscriptionPlan[]>(SUBSCRIPTION_PLANS);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [activeCompanyId, setActiveCompanyIdState] = useState<string>(() => {
    try {
      return localStorage.getItem(ACTIVE_COMPANY_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [language, setLanguageState] = useState<AppLanguage>('en');
  const [offices, setOffices] = useState<Office[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [employees, setEmployees] = useState<EmployeeFull[]>([]);
  const [deletedEmployees, setDeletedEmployees] = useState<EmployeeFull[]>([]);
  const [rosters, setRosters] = useState<Roster[]>([]);
  const [activeRosterId, setActiveRosterId] = useState<string | null>(null);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [supportRequests, setSupportRequests] = useState<SupportRequest[]>([]);
  const [documentUploads, setDocumentUploads] = useState<DocumentUploadRecord[]>([]);

  const [selectedEmployeePortalId, setSelectedEmployeePortalId] = useState<string>('');
  const [selectedDriverPortalId, setSelectedDriverPortalId] = useState<string>('');
  const [selectedVendorPortalId, setSelectedVendorPortalId] = useState<string>('');

  const [integrations, setIntegrations] = useState<IntegrationStatus>({
    routingProvider: 'OSRM (OpenStreetMap Real Road Network)',
    googleMapsConfigured: false,
    mapboxConfigured: false,
    orToolsConfigured: false,
    paymentsConfigured: false,
    emailConfigured: false,
    whatsappConfigured: false,
    ocrConfigured: false,
  });

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4800);
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  const setActiveCompanyId = useCallback((id: string) => {
    setActiveCompanyIdState(id);
    try {
      localStorage.setItem(ACTIVE_COMPANY_STORAGE_KEY, id);
    } catch {
      // ignore storage errors
    }
  }, []);

  const loadWorkspace = useCallback(async (companyId: string) => {
    if (!companyId) return;
    setDbLoading(true);
    setDbError(null);
    try {
      const res = await clientApiFetch(`/api/companies/${encodeURIComponent(companyId)}/workspace`, {
        headers: { 'x-company-id': companyId },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Failed to load workspace (HTTP ${res.status})`);
      }
      const data = await res.json();
      setOffices(Array.isArray(data.offices) ? data.offices : []);
      setShifts(Array.isArray(data.shifts) ? data.shifts : []);
      setVendors(Array.isArray(data.vendors) ? data.vendors : []);
      setDrivers(Array.isArray(data.drivers) ? data.drivers : []);
      setVehicles(Array.isArray(data.vehicles) ? data.vehicles : []);
      setEmployees(Array.isArray(data.employees) ? data.employees : []);
      setDeletedEmployees(Array.isArray(data.deletedEmployees) ? data.deletedEmployees : []);
      const loadedRosters: Roster[] = Array.isArray(data.rosters) ? data.rosters : [];
      setRosters(loadedRosters);
      setActiveRosterId((prev) => (prev && loadedRosters.some((r) => r.id === prev) ? prev : loadedRosters[0]?.id || null));
      setComplaints(Array.isArray(data.complaints) ? data.complaints : []);
      setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
      setAuditLogs(Array.isArray(data.auditLogs) ? data.auditLogs : []);
      setDocumentUploads(Array.isArray(data.documentUploads) ? data.documentUploads : []);
      if (data.employees?.[0]?.id) setSelectedEmployeePortalId(data.employees[0].id);
      if (data.drivers?.[0]?.id) setSelectedDriverPortalId(data.drivers[0].id);
      if (data.vendors?.[0]?.id) setSelectedVendorPortalId(data.vendors[0].id);
      if (data.company?.settings?.language) {
        setLanguageState(data.company.settings.language);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect to SmartCab database.';
      setDbError(msg);
      showToast(msg, 'error');
    } finally {
      setDbLoading(false);
    }
  }, [showToast]);

  const refreshWorkspace = useCallback(async (targetCompanyId?: string) => {
    const cmpRes = await clientApiFetch('/api/companies');
    if (cmpRes.ok) {
      const cmpData = await cmpRes.json();
      const list: Company[] = Array.isArray(cmpData.companies) ? cmpData.companies : [];
      setCompanies(list);
      const desired = targetCompanyId || activeCompanyId;
      const valid = list.find((c) => c.id === desired)?.id || list[0]?.id || '';
      if (valid) {
        if (valid !== activeCompanyId) setActiveCompanyId(valid);
        await loadWorkspace(valid);
      } else {
        setDbLoading(false);
      }
    }
  }, [activeCompanyId, loadWorkspace, setActiveCompanyId]);

  useEffect(() => {
    clientApiFetch('/api/health')
      .then((r) => r.json())
      .then((data: IntegrationStatus) => {
        if (data && data.routingProvider) setIntegrations(data);
      })
      .catch(() => {});

    (async () => {
      try {
        const res = await clientApiFetch('/api/companies');
        if (!res.ok) throw new Error('Failed to load companies from database.');
        const data = await res.json();
        const list: Company[] = Array.isArray(data.companies) ? data.companies : [];
        setCompanies(list);
        let storedId = '';
        try {
          storedId = localStorage.getItem(ACTIVE_COMPANY_STORAGE_KEY) || '';
        } catch {
          storedId = '';
        }
        const initialId = list.find((c) => c.id === storedId)?.id || list[0]?.id || '';
        if (initialId) {
          setActiveCompanyIdState(initialId);
          await loadWorkspace(initialId);
        } else {
          setDbLoading(false);
        }
      } catch (err) {
        setDbError(err instanceof Error ? err.message : 'Database connection error.');
        setDbLoading(false);
      }
    })();
  }, [loadWorkspace]);

  // Reload tenant workspace whenever user switches company
  useEffect(() => {
    if (!activeCompanyId) return;
    if (companies.length > 0) {
      void loadWorkspace(activeCompanyId);
    }
  }, [activeCompanyId]);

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
            const data = snap.data() as { role?: UserRole };
            if (data.role) setRole(isSuper ? 'super_admin' : data.role);
          } else {
            const initialRole: UserRole = isSuper ? 'super_admin' : 'company_admin';
            await setDoc(userRef, {
              uid: fbUser.uid,
              email: fbUser.email || '',
              displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'User',
              role: initialRole,
              companyId: activeCompanyId || 'canary-yellow-logistics',
              updatedAt: new Date().toISOString(),
            });
            setRole(initialRole);
          }
        } catch (err) {
          console.warn('User profile sync note:', err);
          if (isSuper) setRole('super_admin');
        }
      }
    });
    return unsub;
  }, [activeCompanyId]);

  const actorEmail = user?.email || `${role}@smartcab.local`;

  const apiFetch = useCallback(
    async (url: string, options: RequestInit = {}, companyOverride?: string) => {
      const cid = companyOverride || activeCompanyId;
      const res = await fetch(apiUrl(url), {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...(cid ? { 'x-company-id': cid } : {}),
          ...(options.headers || {}),
        },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || `Request failed (HTTP ${res.status}).`);
      }
      return json;
    },
    [activeCompanyId]
  );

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
      if (!activeCompanyId) return;
      apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/notifications`, {
        method: 'POST',
        body: JSON.stringify({ title, message, category }),
      })
        .then((d) => {
          if (d.notification) setNotifications((prev) => [d.notification, ...prev].slice(0, 100));
        })
        .catch(() => {});
    },
    [activeCompanyId, apiFetch]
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
      setView('landing');
      showToast('Signed out.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'auth');
    }
  }, [user, showToast]);

  const enterDemoRole = useCallback((r: UserRole, targetView?: AppView) => {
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

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    if (activeCompanyId) {
      apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/notifications/${encodeURIComponent(id)}/read`, {
        method: 'PATCH',
      }).catch(() => {});
    }
  };

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    if (activeCompanyId) {
      apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/notifications/read-all`, {
        method: 'POST',
      }).catch(() => {});
    }
  };

  // --- Real DB Mutations ---
  const registerCompany: AppContextValue['registerCompany'] = async (c) => {
    const data = await apiFetch('/api/companies', {
      method: 'POST',
      body: JSON.stringify(c),
    });
    const created: Company = data.company;
    setCompanies((prev) => [...prev, created]);
    setActiveCompanyId(created.id);
    addAudit('company.created', created.name, `${created.city}, ${created.country}`);
    showToast(`Saved company "${created.name}" to database.`);
    return created;
  };

  const updateCompanyStatus = (id: string, status: Company['status']) => {
    apiFetch(`/api/companies/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) }, id)
      .then((d) => {
        setCompanies((prev) => prev.map((c) => (c.id === id ? d.company : c)));
        showToast(`Company status updated to ${status}.`);
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'Failed to update status.', 'error'));
  };

  const updateCompanyPlan = (id: string, planId: string) => {
    apiFetch(`/api/companies/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ planId }) }, id)
      .then((d) => {
        setCompanies((prev) => prev.map((c) => (c.id === id ? d.company : c)));
        showToast('Company subscription plan updated.');
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'Failed to update plan.', 'error'));
  };

  const updateCompanySettings = (id: string, patch: Partial<Company>) => {
    apiFetch(`/api/companies/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }, id)
      .then((d) => {
        setCompanies((prev) => prev.map((c) => (c.id === id ? d.company : c)));
        showToast('Company settings saved to database.');
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'Failed to save settings.', 'error'));
  };

  const updatePlan = (plan: SubscriptionPlan) => {
    setPlans((prev) => prev.map((p) => (p.id === plan.id ? plan : p)));
    showToast(`Updated ${plan.name} limits.`);
  };

  const resolveSupportRequest = (id: string) => {
    setSupportRequests((prev) => prev.map((r) => (r.id === id ? { ...r, status: 'resolved' } : r)));
    showToast('Support request marked resolved.');
  };

  const upsertOffice = async (o: Office): Promise<Office> => {
    const cid = o.companyId || activeCompanyId;
    const data = await apiFetch(`/api/companies/${encodeURIComponent(cid)}/offices`, {
      method: 'POST',
      body: JSON.stringify(o),
    }, cid);
    const saved: Office = data.office;
    setOffices((prev) => (prev.some((x) => x.id === saved.id) ? prev.map((x) => (x.id === saved.id ? saved : x)) : [...prev, saved]));
    showToast(`Saved office "${saved.name}" to database.`);
    return saved;
  };

  const deleteOffice = async (id: string) => {
    await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/offices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setOffices((prev) => prev.filter((x) => x.id !== id));
    showToast('Office removed from database.');
  };

  const upsertShift = async (s: Shift): Promise<Shift> => {
    const cid = s.companyId || activeCompanyId;
    const data = await apiFetch(`/api/companies/${encodeURIComponent(cid)}/shifts`, {
      method: 'POST',
      body: JSON.stringify(s),
    }, cid);
    const saved: Shift = data.shift;
    setShifts((prev) => (prev.some((x) => x.id === saved.id) ? prev.map((x) => (x.id === saved.id ? saved : x)) : [...prev, saved]));
    showToast(`Saved shift "${saved.name}" to database.`);
    return saved;
  };

  const deleteShift = async (id: string) => {
    await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/shifts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setShifts((prev) => prev.filter((x) => x.id !== id));
    showToast('Shift removed.');
  };

  const upsertVendor = async (v: Vendor): Promise<Vendor> => {
    const cid = v.companyId || activeCompanyId;
    const data = await apiFetch(`/api/companies/${encodeURIComponent(cid)}/vendors`, {
      method: 'POST',
      body: JSON.stringify(v),
    }, cid);
    const saved: Vendor = data.vendor;
    setVendors((prev) => (prev.some((x) => x.id === saved.id) ? prev.map((x) => (x.id === saved.id ? saved : x)) : [...prev, saved]));
    showToast(`Saved vendor "${saved.name}".`);
    return saved;
  };

  const deleteVendor = async (id: string) => {
    await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/vendors/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setVendors((prev) => prev.filter((x) => x.id !== id));
    showToast('Vendor removed.');
  };

  const upsertVehicle = async (v: Vehicle): Promise<Vehicle> => {
    const cid = v.companyId || activeCompanyId;
    const data = await apiFetch(`/api/companies/${encodeURIComponent(cid)}/vehicles`, {
      method: 'POST',
      body: JSON.stringify(v),
    }, cid);
    const saved: Vehicle = data.vehicle;
    setVehicles((prev) => (prev.some((x) => x.id === saved.id) ? prev.map((x) => (x.id === saved.id ? saved : x)) : [...prev, saved]));
    showToast(`Saved vehicle "${saved.vehicleNumber}".`);
    return saved;
  };

  const deleteVehicle = async (id: string) => {
    await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/vehicles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setVehicles((prev) => prev.filter((x) => x.id !== id));
    showToast('Vehicle removed.');
  };

  const upsertDriver = async (d: Driver): Promise<Driver> => {
    const cid = d.companyId || activeCompanyId;
    const data = await apiFetch(`/api/companies/${encodeURIComponent(cid)}/drivers`, {
      method: 'POST',
      body: JSON.stringify(d),
    }, cid);
    const saved: Driver = data.driver;
    setDrivers((prev) => (prev.some((x) => x.id === saved.id) ? prev.map((x) => (x.id === saved.id ? saved : x)) : [...prev, saved]));
    showToast(`Saved driver "${saved.name}".`);
    return saved;
  };

  const deleteDriver = async (id: string) => {
    await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/drivers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setDrivers((prev) => prev.filter((x) => x.id !== id));
    showToast('Driver removed.');
  };

  const upsertEmployee = async (e: EmployeeFull): Promise<{ ok: true; employee: EmployeeFull } | { ok: false; error: string }> => {
    const cid = e.companyId || activeCompanyId;
    try {
      const data = await apiFetch(`/api/companies/${encodeURIComponent(cid)}/employees`, {
        method: 'POST',
        body: JSON.stringify({ ...e, actorEmail }),
      }, cid);
      const saved: EmployeeFull = data.employee;
      setEmployees((prev) => (prev.some((x) => x.id === saved.id) ? prev.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...prev]));
      if (data.addressChanged) {
        showToast(`Updated "${saved.name}". Address history saved & verification refreshed.`, 'info');
      } else {
        showToast(`Saved employee "${saved.name}" to database.`);
      }
      return { ok: true, employee: saved };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save employee.';
      showToast(msg, 'error');
      return { ok: false, error: msg };
    }
  };

  const saveVerifiedEmployees = async (
    officeId: string,
    shiftId: string,
    records: VerifySavePayloadItem[],
    allowUpdateExisting = false
  ): Promise<VerifySaveResponse> => {
    const res = await clientApiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/employees/verify-save`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-company-id': activeCompanyId,
      },
      body: JSON.stringify({
        officeId,
        shiftId,
        records,
        verifiedBy: actorEmail,
        allowUpdateExisting,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok && !Array.isArray(data.saved)) {
      throw new Error(data.error || `Failed to save employees (HTTP ${res.status}).`);
    }
    const result: VerifySaveResponse = {
      saved: Array.isArray(data.saved) ? data.saved : [],
      savedIds: Array.isArray(data.savedIds) ? data.savedIds : [],
      failed: Array.isArray(data.failed) ? data.failed : [],
      duplicates: Array.isArray(data.duplicates) ? data.duplicates : [],
    };
    if (result.saved.length > 0) {
      setEmployees((prev) => {
        const byId = new Map(prev.map((e) => [e.id, e]));
        for (const s of result.saved) byId.set(s.id, s);
        return Array.from(byId.values());
      });
    }
    return result;
  };

  const bulkAddEmployees = async (list: EmployeeFull[]): Promise<VerifySaveResponse> => {
    const res = await saveVerifiedEmployees(
      list[0]?.officeId || offices[0]?.id || '',
      list[0]?.shiftId || shifts[0]?.id || '',
      list.map((e) => ({
        tempId: e.id,
        employeeCode: e.employeeCode,
        name: e.name,
        phone: e.address?.mobile || '',
        alternateMobile: e.address?.alternateMobile || '',
        email: e.address?.email || '',
        addressLine: e.address?.addressLine || e.locality || '',
        houseNumber: e.address?.houseNumber || '',
        street: e.address?.street || '',
        sector: e.address?.sector || '',
        district: e.address?.district || '',
        city: e.city,
        state: e.address?.state || '',
        pinCode: e.address?.pinCode || '',
        serviceType: e.serviceType,
        lat: e.lat,
        lng: e.lng,
      })),
      false
    );
    if (res.saved.length > 0) {
      showToast(`Saved ${res.saved.length} employee${res.saved.length === 1 ? '' : 's'} to database.`);
    } else if (res.duplicates.length > 0) {
      showToast(`${res.duplicates.length} duplicate record(s) already exist in database.`, 'info');
    } else if (res.failed.length > 0) {
      showToast(res.failed[0].reason, 'error');
    }
    return res;
  };

  const deleteEmployee = async (id: string): Promise<boolean> => {
    try {
      const target = employees.find((x) => x.id === id);
      const data = await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/employees/${encodeURIComponent(id)}?actorEmail=${encodeURIComponent(actorEmail)}`, {
        method: 'DELETE',
      });
      setEmployees((prev) => prev.filter((x) => x.id !== id));
      if (target) {
        setDeletedEmployees((prev) => [{ ...target, status: 'inactive', isDeleted: true, deletedAt: new Date().toISOString() }, ...prev]);
      }
      if (Array.isArray(data.affectedRosters) && data.affectedRosters.length > 0) {
        await loadWorkspace(activeCompanyId);
        showToast(`Employee moved to Deleted and removed from ${data.affectedRosters.length} active roster(s).`, 'info');
      } else {
        showToast('Employee moved to Deleted (can be restored anytime).');
      }
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete employee.', 'error');
      return false;
    }
  };

  const restoreEmployee = async (id: string): Promise<boolean> => {
    try {
      const data = await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/employees/${encodeURIComponent(id)}/restore`, {
        method: 'POST',
        body: JSON.stringify({ actorEmail }),
      });
      const restored: EmployeeFull = data.employee;
      setDeletedEmployees((prev) => prev.filter((x) => x.id !== id));
      setEmployees((prev) => [restored, ...prev.filter((x) => x.id !== id)]);
      showToast(`Restored "${restored.name}" as active employee.`);
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to restore employee.', 'error');
      return false;
    }
  };

  const bulkUpdateEmployeeShift = async (ids: string[], shiftId: string) => {
    await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/employees/bulk-shift`, {
      method: 'POST',
      body: JSON.stringify({ ids, shiftId }),
    });
    const idSet = new Set(ids);
    setEmployees((prev) => prev.map((e) => (idSet.has(e.id) ? { ...e, shiftId } : e)));
    showToast(`Updated shift for ${ids.length} employees in database.`);
  };

  const persistRosterUpdate = useCallback(
    (updated: Roster) => {
      apiFetch(`/api/companies/${encodeURIComponent(updated.companyId)}/rosters/${encodeURIComponent(updated.id)}`, {
        method: 'PUT',
        body: JSON.stringify(updated),
      }, updated.companyId).catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to persist roster change.', 'error');
      });
    },
    [apiFetch, showToast]
  );

  const saveRoster = async (r: Roster): Promise<Roster> => {
    const data = await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/rosters`, {
      method: 'POST',
      body: JSON.stringify(r),
    });
    const saved: Roster = data.roster;
    setRosters((prev) => (prev.some((x) => x.id === saved.id) ? prev.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...prev]));
    setActiveRosterId(saved.id);
    setCompanies((prev) =>
      prev.map((c) => (c.id === activeCompanyId ? { ...c, optimizationsUsed: c.optimizationsUsed + 1 } : c))
    );
    showToast(`Roster saved: ${saved.assignedEmployees} assigned across ${saved.routes.length} cabs.`);
    return saved;
  };

  const hydratePersistedRoster = useCallback((saved: Roster) => {
    setRosters((prev) =>
      prev.some((x) => x.id === saved.id)
        ? prev.map((x) => (x.id === saved.id ? saved : x))
        : [saved, ...prev]
    );
    setActiveRosterId(saved.id);
    setCompanies((prev) =>
      prev.map((c) => (c.id === saved.companyId ? { ...c, optimizationsUsed: c.optimizationsUsed + 1 } : c))
    );
    showToast(`Roster generated & saved: ${saved.assignedEmployees} assigned across ${saved.routes.length} cabs.`);
  }, [showToast]);

  const updateRosterStatus = async (id: string, status: Roster['status']) => {
    const data = await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/rosters/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, actorEmail }),
    });
    const updated: Roster = data.roster;
    setRosters((prev) => prev.map((r) => (r.id === id ? updated : r)));
    showToast(`Roster marked ${status}.`);
  };

  const deleteRoster = async (id: string): Promise<boolean> => {
    try {
      await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/rosters/${encodeURIComponent(id)}?actorEmail=${encodeURIComponent(actorEmail)}`, {
        method: 'DELETE',
      });
      setRosters((prev) => {
        const next = prev.filter((r) => r.id !== id);
        if (activeRosterId === id) setActiveRosterId(next[0]?.id || null);
        return next;
      });
      showToast('Roster deleted.');
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete roster.', 'error');
      return false;
    }
  };

  const duplicateRoster = async (id: string): Promise<Roster | null> => {
    const src = rosters.find((r) => r.id === id);
    if (!src) return null;
    const now = new Date().toISOString();
    const newId = `roster-${Date.now()}`;
    const copy: Roster = {
      ...src,
      id: newId,
      status: 'draft',
      versionNumber: undefined,
      approvedBy: undefined,
      lockedAt: undefined,
      createdAt: now,
      updatedAt: now,
      routes: src.routes.map((rt, idx) => ({
        ...rt,
        id: `${newId}-cab-${idx + 1}`,
        tripStatus: 'scheduled',
        stops: rt.stops.map((s) => ({ ...s, pickupStatus: 'pending' })),
      })),
    };
    return await saveRoster(copy);
  };

  const replaceVehicleInRoster = (rosterId: string, routeId: string, newVehicleId: string) => {
    if (!newVehicleId || newVehicleId.startsWith('type:')) {
      setRosters((prev) =>
        prev.map((r) => {
          if (r.id !== rosterId) return r;
          const target = r.routes.find((rt) => rt.id === routeId);
          if (!target) return r;
          const cabLabel: CabCategoryName =
            newVehicleId === 'type:tempo' || target.stops.length > 6
              ? 'Tempo Traveller'
              : newVehicleId === 'type:suv' || target.stops.length > 4
              ? 'SUV'
              : (target.recommendedCabType as CabCategoryName) || 'Sedan';
          const cabCap = cabLabel === 'Tempo Traveller' ? 12 : cabLabel === 'SUV' ? 6 : 4;
          const updated: Roster = {
            ...r,
            updatedAt: new Date().toISOString(),
            routes: r.routes.map((rt) => {
              if (rt.id !== routeId) return rt;
              return {
                ...rt,
                vehicleId: `type:${cabLabel.toLowerCase().replace(/\s+/g, '-')}`,
                vehicleNumber: `${cabLabel} (Unassigned)`,
                vehicleType: cabLabel,
                capacity: cabCap,
                recommendedCabType: cabLabel,
                recommendedCabCapacity: cabCap,
                cabAssignmentMode: 'cab_type_only',
                vendorId: '',
                vendorName: '',
                driverId: '',
                driverName: '',
                driverPhone: '',
                utilizationPercent: Math.round((rt.stops.length / Math.max(1, cabCap)) * 100),
              };
            }),
          };
          persistRosterUpdate(updated);
          showToast(`Cleared fleet vehicle. Route set to ${cabLabel} (${cabCap} passenger seats).`, 'info');
          return updated;
        })
      );
      return;
    }

    const newVeh = vehicles.find((v) => v.id === newVehicleId);
    if (!newVeh) return;
    if (!newVeh.available || newVeh.status !== 'active') {
      showToast(`Cannot assign ${newVeh.vehicleNumber}: vehicle is unavailable or in ${newVeh.status}.`, 'error');
      return;
    }
    const passengerSeats = newVeh.includesDriverInCapacity ? Math.max(1, newVeh.capacity - 1) : newVeh.capacity;
    const newDriver =
      drivers.find((d) => d.id === newVeh.assignedDriverId) ||
      drivers.find((d) => d.vendorId === newVeh.vendorId);
    const newVendor = vendors.find((v) => v.id === newVeh.vendorId);

    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        const target = r.routes.find((rt) => rt.id === routeId);
        if (target && passengerSeats < target.stops.length) {
          showToast(`Cannot replace: ${newVeh.vehicleNumber} has ${passengerSeats} passenger seats, route has ${target.stops.length} passengers.`, 'error');
          return r;
        }
        const updated: Roster = {
          ...r,
          updatedAt: new Date().toISOString(),
          routes: r.routes.map((rt) => {
            if (rt.id !== routeId) return rt;
            return {
              ...rt,
              vehicleId: newVeh.id,
              vehicleNumber: newVeh.vehicleNumber,
              vehicleType: newVeh.vehicleType,
              capacity: passengerSeats,
              cabAssignmentMode: 'fleet_vehicle',
              vendorId: newVeh.vendorId,
              vendorName: newVendor?.name || rt.vendorName,
              driverId: newDriver?.id || rt.driverId,
              driverName: newVeh.driverName || newDriver?.name || rt.driverName,
              driverPhone: newVeh.driverMobile || newDriver?.phone || rt.driverPhone,
              utilizationPercent: Math.round((rt.stops.length / Math.max(1, passengerSeats)) * 100),
            };
          }),
        };
        persistRosterUpdate(updated);
        showToast(`Replaced vehicle with ${newVeh.vehicleNumber} (${passengerSeats} passenger seats).`);
        return updated;
      })
    );
  };

  const overrideCabTypeInRoster = (rosterId: string, routeId: string, cabLabel: CabCategoryName) => {
    const cabCap = cabLabel === 'Tempo Traveller' ? 12 : cabLabel === 'SUV' ? 6 : 4;
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        const target = r.routes.find((rt) => rt.id === routeId);
        if (!target) return r;
        if (cabCap < target.stops.length) {
          showToast(`Cannot set ${cabLabel} (${cabCap} pax): route has ${target.stops.length} passengers.`, 'error');
          return r;
        }
        const isTypeOnly =
          target.cabAssignmentMode === 'cab_type_only' ||
          !target.vehicleId ||
          target.vehicleId.startsWith('type:');
        const updated: Roster = {
          ...r,
          updatedAt: new Date().toISOString(),
          routes: r.routes.map((rt) => {
            if (rt.id !== routeId) return rt;
            const seatTag = `${cabCap}-Seater`;
            return {
              ...rt,
              recommendedCabType: cabLabel,
              recommendedCabCapacity: cabCap,
              vehicleType: isTypeOnly ? `${seatTag} (${cabLabel})` : rt.vehicleType,
              vehicleId: isTypeOnly ? `type:${cabLabel.toLowerCase().replace(/\s+/g, '-')}` : rt.vehicleId,
              vehicleNumber: isTypeOnly ? `${seatTag} (${cabLabel} — Pending Reg.)` : rt.vehicleNumber,
              capacity: isTypeOnly ? cabCap : rt.capacity,
              utilizationPercent: Math.round(
                (rt.stops.length / Math.max(1, isTypeOnly ? cabCap : rt.capacity)) * 100
              ),
            };
          }),
        };
        persistRosterUpdate(updated);
        showToast(`Updated cab type to ${cabCap}-Seater (${cabLabel}).`);
        return updated;
      })
    );
  };

  const removeEmployeeFromRoute = (rosterId: string, routeId: string, employeeId: string) => {
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        const rt = r.routes.find((x) => x.id === routeId);
        const stop = rt?.stops.find((s) => s.employeeId === employeeId);
        if (!rt || !stop) return r;
        const nextRoutes = r.routes
          .map((x) => {
            if (x.id !== routeId) return x;
            const stops = x.stops.filter((s) => s.employeeId !== employeeId).map((s, i) => ({ ...s, sequence: i + 1 }));
            return {
              ...x,
              routingMode: 'manual' as const,
              isManualOrder: true,
              sequenceMethod: 'manual' as const,
              stops,
              utilizationPercent: Math.round((stops.length / Math.max(1, x.capacity)) * 100),
            };
          })
          .filter((x) => x.stops.length > 0);
        const alreadyUn = r.unassigned.some((u) => u.employeeId === employeeId);
        const unassigned = alreadyUn
          ? r.unassigned
          : [
              ...r.unassigned,
              {
                employeeId: stop.employeeId,
                employeeCode: stop.employeeCode,
                employeeName: stop.employeeName,
                city: stop.city,
                originalAddress: stop.originalAddress || `${stop.locality}, ${stop.city}`,
                reasonCode: 'manually_removed' as const,
                reasonMessage: `Manually removed from ${rt.routeLabel}.`,
              },
            ];
        const policyEnabled = r.femaleFirstPolicy !== false;
        const policySummary = computeRosterPolicySummary(
          nextRoutes.map((rt) => ({ ...rt, stops: [...rt.stops] })),
          policyEnabled
        );
        const enrichedRoutes = nextRoutes.map((rt) => {
          const clone = { ...rt, stops: rt.stops.map((s) => ({ ...s })) };
          computeRouteDropPolicyMeta(clone, policyEnabled);
          return clone;
        });
        const updated: Roster = {
          ...r,
          routingMode: 'manual',
          routes: enrichedRoutes,
          policySummary,
          unassigned,
          assignedEmployees: enrichedRoutes.reduce((acc, x) => acc + x.stops.length, 0),
          updatedAt: new Date().toISOString(),
        };
        persistRosterUpdate(updated);
        showToast(`Removed ${stop.employeeName} from ${rt.routeLabel}.`, 'info');
        return updated;
      })
    );
  };

  const addEmployeeToRoute = (rosterId: string, routeId: string, employeeId: string) => {
    const emp = employees.find((e) => e.id === employeeId);
    if (!emp) return;
    const hasCoords =
      typeof emp.lat === 'number' &&
      typeof emp.lng === 'number' &&
      Number.isFinite(emp.lat) &&
      Number.isFinite(emp.lng) &&
      !(emp.lat === 0 && emp.lng === 0);
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        if (r.routes.some((rt) => rt.stops.some((s) => s.employeeId === employeeId))) {
          showToast(`${emp.name} is already assigned to an active route in this roster.`, 'error');
          return r;
        }
        const rt = r.routes.find((x) => x.id === routeId);
        if (!rt) return r;
        if (rt.stops.length >= rt.capacity) {
          showToast(`${rt.routeLabel} is full (${rt.stops.length}/${rt.capacity} passenger seats).`, 'error');
          return r;
        }
        const origAddr = (emp.address?.addressLine || emp.locality || emp.city || '').trim();
        const phone = emp.address?.mobile || '';
        const newStop = {
          sequence: rt.stops.length + 1,
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          employeeName: emp.name,
          locality: emp.locality || origAddr || emp.city,
          originalAddress: origAddr,
          phone,
          localityGroup: rt.zoneLabel || emp.city,
          locationSource: (hasCoords ? 'exact_gps' : 'address_estimate') as 'exact_gps' | 'address_estimate',
          city: emp.city,
          lat: hasCoords ? emp.lat! : null,
          lng: hasCoords ? emp.lng! : null,
          etaTime: rt.officeArrivalTime,
          etaDate: rt.officeArrivalDate,
          legDistanceKm: 0,
          legDurationMin: 0,
          cumulativeRideMin: hasCoords ? (emp.officeDurationMin ?? 0) : 0,
          directDistanceKm: hasCoords ? emp.officeDistanceKm : undefined,
          directDurationMin: hasCoords ? (emp.officeDurationMin ?? 0) : 0,
          detourRatio: hasCoords ? 1 : 0,
          pickupStatus: 'pending' as const,
          mobileMasked: phone.replace(/\D/g, '').length >= 4 ? `••••${phone.replace(/\D/g, '').slice(-4)}` : phone,
          gender: emp.gender,
          dropPriority: resolveEmployeeDropPriority(emp),
          needsGenderReview: resolveEmployeeDropPriority(emp) === 'unspecified',
        };
        const policyEnabled = r.femaleFirstPolicy !== false;
        const nextRoutes = r.routes.map((x) => {
          if (x.id !== routeId) return x;
          const stops = [...x.stops, newStop];
          const clone = {
            ...x,
            routingMode: 'manual' as const,
            isManualOrder: true,
            sequenceMethod: 'manual' as const,
            stops: stops.map((s) => ({ ...s })),
            utilizationPercent: Math.round((stops.length / Math.max(1, x.capacity)) * 100),
          };
          computeRouteDropPolicyMeta(clone, policyEnabled);
          return clone;
        });
        const updated: Roster = {
          ...r,
          routingMode: 'manual',
          routes: nextRoutes,
          policySummary: computeRosterPolicySummary(nextRoutes.map((rt) => ({ ...rt, stops: rt.stops.map((s) => ({ ...s })) })), policyEnabled),
          unassigned: r.unassigned.filter((u) => u.employeeId !== employeeId),
          assignedEmployees: nextRoutes.reduce((acc, x) => acc + x.stops.length, 0),
          updatedAt: new Date().toISOString(),
        };
        persistRosterUpdate(updated);
        showToast(`Added ${emp.name} to ${rt.routeLabel}.`);
        return updated;
      })
    );
  };

  const deleteRouteFromRoster = (rosterId: string, routeId: string) => {
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        const rt = r.routes.find((x) => x.id === routeId);
        if (!rt) return r;
        const nextRoutes = r.routes.filter((x) => x.id !== routeId);
        const movedToUn = rt.stops.map((s) => ({
          employeeId: s.employeeId,
          employeeCode: s.employeeCode,
          employeeName: s.employeeName,
          city: s.city,
          reasonCode: 'manually_removed' as const,
          reasonMessage: `Route ${rt.routeLabel} was deleted.`,
        }));
        const existingUnIds = new Set(r.unassigned.map((u) => u.employeeId));
        const policyEnabled = r.femaleFirstPolicy !== false;
        const updated: Roster = {
          ...r,
          routes: nextRoutes,
          policySummary: computeRosterPolicySummary(nextRoutes.map((rt) => ({ ...rt, stops: rt.stops.map((s) => ({ ...s })) })), policyEnabled),
          unassigned: [...r.unassigned, ...movedToUn.filter((u) => !existingUnIds.has(u.employeeId))],
          assignedEmployees: nextRoutes.reduce((acc, x) => acc + x.stops.length, 0),
          totalDistanceKm: Number(nextRoutes.reduce((acc, x) => acc + x.totalDistanceKm, 0).toFixed(2)),
          totalDurationMin: Math.round(nextRoutes.reduce((acc, x) => acc + x.totalDurationMin, 0)),
          updatedAt: new Date().toISOString(),
        };
        persistRosterUpdate(updated);
        showToast(`Deleted route ${rt.routeLabel}. ${rt.stops.length} employee(s) moved to Unassigned.`, 'info');
        return updated;
      })
    );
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
        const policyEnabled = r.femaleFirstPolicy !== false;
        const nextRoutes = r.routes
          .map((rt) => {
            if (rt.id === fromRouteId) {
              const stops = rt.stops
                .filter((s) => s.employeeId !== employeeId)
                .map((s, idx) => ({ ...s, sequence: idx + 1 }));
              const clone = {
                ...rt,
                routingMode: 'manual' as const,
                isManualOrder: true,
                sequenceMethod: 'manual' as const,
                stops,
                utilizationPercent: Math.round((stops.length / Math.max(1, rt.capacity)) * 100),
              };
              computeRouteDropPolicyMeta(clone, policyEnabled);
              return clone;
            }
            if (rt.id === toRouteId) {
              const stops = [...rt.stops, { ...stop, sequence: rt.stops.length + 1 }];
              const clone = {
                ...rt,
                routingMode: 'manual' as const,
                isManualOrder: true,
                sequenceMethod: 'manual' as const,
                stops,
                utilizationPercent: Math.round((stops.length / Math.max(1, rt.capacity)) * 100),
              };
              computeRouteDropPolicyMeta(clone, policyEnabled);
              return clone;
            }
            return rt;
          })
          .filter((rt) => rt.stops.length > 0);
        const updated: Roster = {
          ...r,
          routingMode: 'manual',
          policySummary: computeRosterPolicySummary(nextRoutes.map((rt) => ({ ...rt, stops: rt.stops.map((s) => ({ ...s })) })), policyEnabled),
          updatedAt: new Date().toISOString(),
          routes: nextRoutes,
        };
        persistRosterUpdate(updated);
        showToast(`${stop.employeeName} moved to ${toRt.routeLabel}.`, 'info');
        return updated;
      })
    );
  };

  const applyRosterSnapshot = (snapshot: Roster) => {
    const stamped = { ...snapshot, updatedAt: new Date().toISOString() };
    setRosters((prev) => prev.map((r) => (r.id === snapshot.id ? stamped : r)));
    persistRosterUpdate(stamped);
    showToast('Reverted last route edit.', 'info');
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
        const policyEnabled = r.femaleFirstPolicy !== false;
        const nextRoutes = r.routes.map((rt) => {
          if (rt.id !== routeId) return rt;
          const idx = rt.stops.findIndex((s) => s.employeeId === employeeId);
          if (idx < 0) return rt;
          const target = direction === 'up' ? idx - 1 : idx + 1;
          if (target < 0 || target >= rt.stops.length) return rt;
          const next = [...rt.stops];
          const tmp = next[idx];
          next[idx] = next[target];
          next[target] = tmp;
          const clone = {
            ...rt,
            routingMode: 'manual' as const,
            isManualOrder: true,
            sequenceMethod: 'manual' as const,
            stops: next.map((s, i) => ({ ...s, sequence: i + 1 })),
          };
          computeRouteDropPolicyMeta(clone, policyEnabled);
          return clone;
        });
        const updated: Roster = {
          ...r,
          routingMode: 'manual',
          policySummary: computeRosterPolicySummary(nextRoutes.map((rt) => ({ ...rt, stops: rt.stops.map((s) => ({ ...s })) })), policyEnabled),
          updatedAt: new Date().toISOString(),
          routes: nextRoutes,
        };
        persistRosterUpdate(updated);
        return updated;
      })
    );
  };

  const moveStopToPositionInRoute = (
    rosterId: string,
    routeId: string,
    draggedEmployeeId: string,
    targetEmployeeId: string
  ) => {
    if (draggedEmployeeId === targetEmployeeId) return;
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        const policyEnabled = r.femaleFirstPolicy !== false;
        const nextRoutes = r.routes.map((rt) => {
          if (rt.id !== routeId) return rt;
          const fromIdx = rt.stops.findIndex((s) => s.employeeId === draggedEmployeeId);
          const toIdx = rt.stops.findIndex((s) => s.employeeId === targetEmployeeId);
          if (fromIdx < 0 || toIdx < 0) return rt;
          const next = [...rt.stops];
          const [moved] = next.splice(fromIdx, 1);
          next.splice(toIdx, 0, moved);
          const clone = {
            ...rt,
            routingMode: 'manual' as const,
            isManualOrder: true,
            sequenceMethod: 'manual' as const,
            stops: next.map((s, i) => ({ ...s, sequence: i + 1 })),
          };
          computeRouteDropPolicyMeta(clone, policyEnabled);
          return clone;
        });
        const updated: Roster = {
          ...r,
          routingMode: 'manual',
          policySummary: computeRosterPolicySummary(nextRoutes.map((rt) => ({ ...rt, stops: rt.stops.map((s) => ({ ...s })) })), policyEnabled),
          updatedAt: new Date().toISOString(),
          routes: nextRoutes,
        };
        persistRosterUpdate(updated);
        const touched = nextRoutes.find((rt) => rt.id === routeId);
        if (touched?.hasPolicyViolation) {
          showToast('Stop order saved — note: this sequence currently violates Female-First, Male-Last drop policy.', 'error');
        } else {
          showToast('Stop order updated manually (saved).', 'info');
        }
        return updated;
      })
    );
  };

  const restoreOptimizedOrder = (rosterId: string, routeId: string) => {
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        const targetRt = r.routes.find((rt) => rt.id === routeId);
        if (!targetRt?.optimizedStopIds?.length) {
          showToast('No saved optimized stop order found. Use Recalculate Sequence instead.', 'info');
          return r;
        }
        const policyEnabled = r.femaleFirstPolicy !== false;
        const rankMap = new Map(targetRt.optimizedStopIds.map((id, i) => [id, i]));
        const nextRoutes = r.routes.map((rt) => {
          if (rt.id !== routeId) return rt;
          const sorted = [...rt.stops].sort((a, b) => {
            const ra = rankMap.get(a.employeeId) ?? 9999;
            const rb = rankMap.get(b.employeeId) ?? 9999;
            return ra - rb;
          });
          const restoredMode =
            rt.geometrySource === 'osrm' ? ('gps' as const) : ('address_provisional' as const);
          const clone = {
            ...rt,
            routingMode: restoredMode,
            isManualOrder: false,
            sequenceMethod:
              rt.geometrySource === 'osrm'
                ? rt.tripType === 'drop' && policyEnabled
                  ? ('osrm_female_first_tsp' as const)
                  : ('osrm_exact_tsp' as const)
                : rt.tripType === 'pickup'
                ? ('locality_pickup' as const)
                : policyEnabled
                ? ('locality_drop_female_first' as const)
                : ('locality_drop' as const),
            stops: sorted.map((s, i) => ({ ...s, sequence: i + 1 })),
          };
          computeRouteDropPolicyMeta(clone, policyEnabled);
          return clone;
        });
        const anyManual = nextRoutes.some((rt) => rt.isManualOrder);
        const allGps = nextRoutes.length > 0 && nextRoutes.every((rt) => rt.routingMode === 'gps' && rt.geometrySource === 'osrm');
        const someGps = nextRoutes.some((rt) => rt.routingMode === 'gps' && rt.geometrySource === 'osrm');
        const updated: Roster = {
          ...r,
          routingMode: anyManual ? 'manual' : allGps ? 'gps' : someGps ? 'hybrid' : 'address_provisional',
          policySummary: computeRosterPolicySummary(nextRoutes.map((rt) => ({ ...rt, stops: rt.stops.map((s) => ({ ...s })) })), policyEnabled),
          routes: nextRoutes,
          updatedAt: new Date().toISOString(),
        };
        persistRosterUpdate(updated);
        showToast(`Restored optimized stop order for ${targetRt.routeLabel}.`);
        return updated;
      })
    );
  };

  const bulkUpdateEmployeeGender: AppContextValue['bulkUpdateEmployeeGender'] = async (updates) => {
    const data = await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/employees/bulk-gender`, {
      method: 'POST',
      body: JSON.stringify({ updates, actorEmail: user?.email || 'admin' }),
    });
    const updateMap = new Map(updates.map((u) => [u.id, u]));
    setEmployees((prev) =>
      prev.map((emp) => {
        const u = updateMap.get(emp.id);
        if (!u) return emp;
        return {
          ...emp,
          ...(u.gender !== undefined ? { gender: u.gender } : {}),
          ...(u.dropPriority !== undefined ? { dropPriority: u.dropPriority } : {}),
        };
      })
    );
    showToast(`Updated gender/drop priority for ${data.updated} employee(s).`);
    return Number(data.updated || 0);
  };

  const updateStopDropPriority: AppContextValue['updateStopDropPriority'] = async (
    rosterId,
    routeId,
    employeeId,
    gender,
    dropPriority = 'auto'
  ) => {
    await bulkUpdateEmployeeGender([{ id: employeeId, gender, dropPriority }]);
    const resolvedDp = resolveEmployeeDropPriority({ gender, dropPriority });
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        const policyEnabled = r.femaleFirstPolicy !== false;
        const nextRoutes = r.routes.map((rt) => {
          if (rt.id !== routeId) return rt;
          const clone = {
            ...rt,
            stops: rt.stops.map((s) =>
              s.employeeId === employeeId
                ? {
                    ...s,
                    gender,
                    dropPriority: resolvedDp,
                    needsGenderReview: resolvedDp === 'unspecified',
                  }
                : { ...s }
            ),
          };
          computeRouteDropPolicyMeta(clone, policyEnabled);
          return clone;
        });
        const updated: Roster = {
          ...r,
          routes: nextRoutes,
          policySummary: computeRosterPolicySummary(nextRoutes.map((rt) => ({ ...rt, stops: rt.stops.map((s) => ({ ...s })) })), policyEnabled),
          updatedAt: new Date().toISOString(),
        };
        persistRosterUpdate(updated);
        return updated;
      })
    );
  };

  const sortRosterRoutes: AppContextValue['sortRosterRoutes'] = async (
    rosterId,
    sortMode,
    routeId,
    force = false
  ) => {
    const data = await apiFetch(
      `/api/companies/${encodeURIComponent(activeCompanyId)}/rosters/${encodeURIComponent(rosterId)}/sort-route`,
      {
        method: 'POST',
        body: JSON.stringify({ sortMode, routeId, force }),
      }
    );
    if (data.requiresConfirmOverwrite) {
      return {
        requiresConfirmOverwrite: true,
        message: data.message,
        manualRouteNames: data.manualRouteNames || [],
      };
    }
    const updated: Roster = data.roster;
    setRosters((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    const labelMap: Record<string, string> = {
      optimized: 'Optimized Road Order',
      locality: 'Locality Order',
      direction: 'Route Direction',
      gender_priority: 'Female-First, Male-Last Priority',
      shift: 'Shift Priority',
    };
    showToast(`Applied ${labelMap[sortMode] || sortMode} and saved to database.`);
    return { roster: updated };
  };

  const recalculateRouteSequence: AppContextValue['recalculateRouteSequence'] = async (
    rosterId,
    routeId,
    force = false
  ) => {
    const data = await apiFetch(
      `/api/companies/${encodeURIComponent(activeCompanyId)}/rosters/${encodeURIComponent(rosterId)}/recalculate-sequence`,
      {
        method: 'POST',
        body: JSON.stringify({ routeId, force }),
      }
    );
    const updated: Roster = data.roster;
    setRosters((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    const skipped = Array.isArray(data.skippedManualRouteIds) ? data.skippedManualRouteIds.length : 0;
    const recalc = Array.isArray(data.recalculatedRouteIds) ? data.recalculatedRouteIds.length : 0;
    if (skipped > 0 && recalc === 0) {
      showToast('Skipped manually adjusted route(s) to preserve your edits.', 'info');
    } else if (skipped > 0) {
      showToast(`Recalculated ${recalc} route(s); preserved ${skipped} manually adjusted route(s).`, 'info');
    } else {
      showToast(`Recalculated stop order for ${recalc} route(s).`);
    }
    return {
      roster: updated,
      recalculatedRouteIds: data.recalculatedRouteIds || [],
      skippedManualRouteIds: data.skippedManualRouteIds || [],
    };
  };

  const changeRouteCapacity: AppContextValue['changeRouteCapacity'] = async (
    rosterId,
    routeId,
    newSeats,
    autoSplit = false
  ) => {
    const data = await apiFetch(
      `/api/companies/${encodeURIComponent(activeCompanyId)}/rosters/${encodeURIComponent(rosterId)}/change-route-capacity`,
      {
        method: 'POST',
        body: JSON.stringify({ routeId, newSeats, autoSplit }),
      }
    );
    if (data.requiresSplitConfirmation) {
      return {
        requiresSplitConfirmation: true,
        message: data.message,
        currentCount: data.currentCount,
        proposedSplitSizes: data.proposedSplitSizes,
      };
    }
    const updated: Roster = data.roster;
    setRosters((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    showToast(
      data.split
        ? `Split route into balanced ${newSeats}-Seater cabs and re-optimized stop order.`
        : `Updated route capacity to ${newSeats}-Seater.`
    );
    return { roster: updated, split: Boolean(data.split) };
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
        const updated: Roster = {
          ...r,
          routes: r.routes.map((rt) =>
            rt.id !== routeId
              ? rt
              : {
                  ...rt,
                  tripStatus: 'in_progress',
                  stops: rt.stops.map((s) => (s.employeeId === employeeId ? { ...s, pickupStatus: status } : s)),
                }
          ),
        };
        persistRosterUpdate(updated);
        return updated;
      })
    );
    addNotification('Stop status updated', `Passenger stop marked ${status.replace('_', ' ')}.`, 'trip');
  };

  const startTrip = (rosterId: string, routeId: string) => {
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        const updated: Roster = {
          ...r,
          routes: r.routes.map((rt) => (rt.id === routeId ? { ...rt, tripStatus: 'in_progress' } : rt)),
        };
        persistRosterUpdate(updated);
        return updated;
      })
    );
    showToast('Trip started.');
  };

  const completeTrip = (rosterId: string, routeId: string) => {
    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        const updated: Roster = {
          ...r,
          routes: r.routes.map((rt) => (rt.id === routeId ? { ...rt, tripStatus: 'completed' } : rt)),
        };
        persistRosterUpdate(updated);
        return updated;
      })
    );
    showToast('Trip marked completed.');
  };

  const addComplaint: AppContextValue['addComplaint'] = (c) => {
    apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/complaints`, {
      method: 'POST',
      body: JSON.stringify({ ...c, createdByUid: user?.uid || `local-${role}` }),
    })
      .then((d) => {
        if (d.complaint) setComplaints((prev) => [d.complaint, ...prev]);
        showToast('Request submitted to transport desk.');
      })
      .catch((err) => showToast(err instanceof Error ? err.message : 'Failed to submit request.', 'error'));
  };

  const updateComplaintStatus = (id: string, status: Complaint['status'], resolutionNote?: string) => {
    apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/complaints/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, resolutionNote }),
    })
      .then(() => {
        setComplaints((prev) => prev.map((c) => (c.id === id ? { ...c, status, resolutionNote } : c)));
        showToast(`Request marked ${status}.`);
      })
      .catch(() => {});
  };

  const addDocumentUpload: AppContextValue['addDocumentUpload'] = (record) => {
    const created: DocumentUploadRecord = {
      ...record,
      id: `upl-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      companyId: activeCompanyId,
      uploadedAt: new Date().toISOString(),
      uploadedBy: actorEmail,
    };
    setDocumentUploads((prev) => [created, ...prev]);
    return created;
  };

  const updateDocumentUpload = (id: string, patch: Partial<DocumentUploadRecord>) => {
    setDocumentUploads((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const deleteDocumentUpload = (id: string) => {
    setDocumentUploads((prev) => prev.filter((d) => d.id !== id));
    clientApiFetch(`/api/uploads/${encodeURIComponent(activeCompanyId)}/${encodeURIComponent(id)}?companyId=${encodeURIComponent(activeCompanyId)}`, {
      method: 'DELETE',
      headers: { 'x-company-id': activeCompanyId },
    }).catch(() => {});
  };

  const activeCompany = companies.find((c) => c.id === activeCompanyId) || companies[0];
  const activeRoster = rosters.find((r) => r.id === activeRosterId) || rosters[0];

  const setLanguage = (lang: AppLanguage) => {
    setLanguageState(lang);
    if (activeCompany) {
      updateCompanySettings(activeCompany.id, {
        settings: {
          maxRideDurationMin: activeCompany.settings?.maxRideDurationMin ?? 60,
          maxDetourRatio: activeCompany.settings?.maxDetourRatio ?? 1.8,
          defaultPickupWindowMin: activeCompany.settings?.defaultPickupWindowMin ?? 60,
          routingProvider: activeCompany.settings?.routingProvider ?? 'osrm',
          emailNotificationsEnabled: activeCompany.settings?.emailNotificationsEnabled ?? false,
          whatsappNotificationsEnabled: activeCompany.settings?.whatsappNotificationsEnabled ?? false,
          currency: activeCompany.settings?.currency ?? 'INR',
          timezone: activeCompany.settings?.timezone ?? 'Asia/Kolkata',
          language: lang,
        },
      });
    }
  };

  return (
    <AppContext.Provider
      value={{
        view,
        setView,
        authReady,
        dbLoading,
        dbError,
        refreshWorkspace,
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
        language,
        setLanguage,
        t: TRANSLATIONS[language],
        plans,
        companies,
        activeCompany,
        offices,
        shifts,
        vendors,
        drivers,
        vehicles,
        employees,
        deletedEmployees,
        rosters,
        activeRosterId,
        setActiveRosterId,
        activeRoster,
        complaints,
        notifications,
        auditLogs,
        supportRequests,
        documentUploads,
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
        saveVerifiedEmployees,
        bulkAddEmployees,
        deleteEmployee,
        restoreEmployee,
        bulkUpdateEmployeeShift,
        bulkUpdateEmployeeGender,
        saveRoster,
        deleteRoster,
        duplicateRoster,
        hydratePersistedRoster,
        updateRosterStatus,
        replaceVehicleInRoster,
        overrideCabTypeInRoster,
        moveEmployeeBetweenCabs,
        removeEmployeeFromRoute,
        addEmployeeToRoute,
        deleteRouteFromRoster,
        reorderStopInRoute,
        moveStopToPositionInRoute,
        restoreOptimizedOrder,
        updateStopDropPriority,
        sortRosterRoutes,
        recalculateRouteSequence,
        changeRouteCapacity,
        applyRosterSnapshot,
        updateStopPickupStatus,
        startTrip,
        completeTrip,
        addComplaint,
        updateComplaintStatus,
        addDocumentUpload,
        updateDocumentUpload,
        deleteDocumentUpload,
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
