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
import type {
  AppNotification,
  AppView,
  AuditLog,
  Company,
  Complaint,
  DocumentUploadRecord,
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
  bulkUpdateEmployeeShift: (ids: string[], shiftId: string) => Promise<void>;

  saveRoster: (r: Roster) => Promise<Roster>;
  hydratePersistedRoster: (r: Roster) => void;
  updateRosterStatus: (id: string, status: Roster['status']) => Promise<void>;
  replaceVehicleInRoster: (rosterId: string, routeId: string, newVehicleId: string) => void;
  moveEmployeeBetweenCabs: (rosterId: string, employeeId: string, fromRouteId: string, toRouteId: string) => void;
  reorderStopInRoute: (rosterId: string, routeId: string, employeeId: string, direction: 'up' | 'down') => void;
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
      const res = await fetch(`/api/companies/${encodeURIComponent(companyId)}/workspace`, {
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
    const cmpRes = await fetch('/api/companies');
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
    fetch('/api/health')
      .then((r) => r.json())
      .then((data: IntegrationStatus) => {
        if (data && data.routingProvider) setIntegrations(data);
      })
      .catch(() => {});

    (async () => {
      try {
        const res = await fetch('/api/companies');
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
      const res = await fetch(url, {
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
        body: JSON.stringify(e),
      }, cid);
      const saved: EmployeeFull = data.employee;
      setEmployees((prev) => (prev.some((x) => x.id === saved.id) ? prev.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...prev]));
      showToast(`Saved employee "${saved.name}" to database.`);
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
    const res = await fetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/employees/verify-save`, {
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
      await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/employees/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      setEmployees((prev) => prev.filter((x) => x.id !== id));
      showToast('Employee deleted from database.');
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete employee.', 'error');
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

  const replaceVehicleInRoster = (rosterId: string, routeId: string, newVehicleId: string) => {
    const newVeh = vehicles.find((v) => v.id === newVehicleId);
    if (!newVeh) return;
    const newDriver = drivers.find((d) => d.id === newVeh.assignedDriverId) || drivers.find((d) => d.vendorId === newVeh.vendorId);
    const newVendor = vendors.find((v) => v.id === newVeh.vendorId);

    setRosters((prev) =>
      prev.map((r) => {
        if (r.id !== rosterId) return r;
        const target = r.routes.find((rt) => rt.id === routeId);
        if (target && newVeh.capacity < target.stops.length) {
          showToast(`Cannot replace: ${newVeh.vehicleNumber} seats ${newVeh.capacity}, route has ${target.stops.length} passengers.`, 'error');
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
        persistRosterUpdate(updated);
        showToast(`Replaced vehicle with ${newVeh.vehicleNumber} and saved.`);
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
        const updated: Roster = {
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
        persistRosterUpdate(updated);
        showToast('Employee reassigned and saved.', 'info');
        return updated;
      })
    );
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
        const updated: Roster = {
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
        persistRosterUpdate(updated);
        return updated;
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
    fetch(`/api/uploads/${encodeURIComponent(activeCompanyId)}/${encodeURIComponent(id)}?companyId=${encodeURIComponent(activeCompanyId)}`, {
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
        bulkUpdateEmployeeShift,
        saveRoster,
        hydratePersistedRoster,
        updateRosterStatus,
        replaceVehicleInRoster,
        moveEmployeeBetweenCabs,
        reorderStopInRoute,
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
