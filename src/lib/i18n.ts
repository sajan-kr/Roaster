export type AppLanguage = 'en' | 'hi';

export interface TranslationMap {
  navDashboard: string;
  navCreateRoster: string;
  navEmployees: string;
  navRoutesMap: string;
  navVehiclesDrivers: string;
  navShiftManagement: string;
  navReports: string;
  navSettings: string;
  createNewRoster: string;
  generateOptimizedRoutes: string;
  confirmEmployeesContinue: string;
}

export const TRANSLATIONS: Record<AppLanguage, TranslationMap> = {
  en: {
    navDashboard: 'Dashboard',
    navCreateRoster: 'Create Roster',
    navEmployees: 'Employees',
    navRoutesMap: 'Routes & Map',
    navVehiclesDrivers: 'Vehicles & Drivers',
    navShiftManagement: 'Shift Management',
    navReports: 'Reports',
    navSettings: 'Settings',
    createNewRoster: 'Create New Roster',
    generateOptimizedRoutes: 'Generate Optimized Routes',
    confirmEmployeesContinue: 'Confirm Employee Details & Continue',
  },
  hi: {
    navDashboard: 'डैशबोर्ड',
    navCreateRoster: 'रोस्टर बनाएं',
    navEmployees: 'कर्मचारी',
    navRoutesMap: 'रूट और मैप',
    navVehiclesDrivers: 'वाहन और ड्राइवर',
    navShiftManagement: 'शिफ्ट प्रबंधन',
    navReports: 'रिपोर्ट्स',
    navSettings: 'सेटिंग्स',
    createNewRoster: 'नया रोस्टर बनाएं',
    generateOptimizedRoutes: 'ऑप्टिमाइज़्ड रूट बनाएं',
    confirmEmployeesContinue: 'कर्मचारी विवरण की पुष्टि करें और आगे बढ़ें',
  },
};

export function formatTime12Hour(hhmm: string): string {
  const clean = (hhmm || '').trim();
  const [hStr, mStr] = clean.split(':');
  const hRaw = Number(hStr);
  const mRaw = Number(mStr);
  if (!clean.includes(':') || Number.isNaN(hRaw) || Number.isNaN(mRaw)) return hhmm;
  const h = ((Math.floor(hRaw) % 24) + 24) % 24;
  const m = Math.max(0, Math.min(59, Math.floor(mRaw)));
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}
