import { AttendanceRecord, LeaveRequest, StoreSettings } from '../types/app';

const SETTINGS_KEY = 'saploen_store_settings_v1';
const ATTENDANCE_KEY = 'saploen_attendance_logs_v1';
const LEAVES_KEY = 'saploen_leave_requests_v1';

// Fixed official coordinates for Sa-Ploen สระเพลิน (ลาดปลาเค้า 50)
export const FIXED_STORE_LAT = 13.8452771;
export const FIXED_STORE_LNG = 100.6018552;
export const FIXED_STORE_ADDRESS =
  'Sa-Ploen สระเพลิน (ลาดปลาเค้า 50) 1/14 ห้อง A1 โครงการเคาท์ 50 ซ. ลาดปลาเค้า 50 แขวงจรเข้บัว ลาดพร้าว กรุงเทพมหานคร 10230';
export const FIXED_STORE_MAPS_URL = 'https://maps.app.goo.gl/Hu6n3nFpDeYMaS6k6';
export const DEFAULT_OWNER_EMAIL = 'sa.ploen2026@gmail.com';

export const DEFAULT_SETTINGS: StoreSettings = {
  storeName: 'สระเพลิน (Sa-Ploen)',
  storeLat: FIXED_STORE_LAT,
  storeLng: FIXED_STORE_LNG,
  radiusMeters: 10,
  workStartTime: '10:00',
  workEndTime: '20:00',
  lateAfterTime: '10:01',
  adminPin: '1234',
  ownerEmail: DEFAULT_OWNER_EMAIL,
  spreadsheetId: '',
  driveFolderId: '',
  employees: [],
};

export function loadLocalSettings(): StoreSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      // Always enforce the exact Sa-Ploen store coordinates
      storeLat: FIXED_STORE_LAT,
      storeLng: FIXED_STORE_LNG,
      ownerEmail: parsed.ownerEmail || DEFAULT_OWNER_EMAIL,
      employees: Array.isArray(parsed.employees) ? parsed.employees : [],
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveLocalSettings(settings: StoreSettings): void {
  const locked: StoreSettings = {
    ...settings,
    storeLat: FIXED_STORE_LAT,
    storeLng: FIXED_STORE_LNG,
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(locked));
}

export function loadLocalAttendance(): AttendanceRecord[] {
  try {
    const raw = localStorage.getItem(ATTENDANCE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalAttendance(records: AttendanceRecord[]): void {
  try {
    localStorage.setItem(ATTENDANCE_KEY, JSON.stringify(records));
  } catch {
    try {
      const compact = records.map((r) => ({
        ...r,
        checkInPhotoUrl: r.checkInPhotoUrl.startsWith('data:') ? '' : r.checkInPhotoUrl,
        checkOutPhotoUrl: r.checkOutPhotoUrl.startsWith('data:') ? '' : r.checkOutPhotoUrl,
      }));
      localStorage.setItem(ATTENDANCE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore if browser storage is completely full
    }
  }
}

export function loadLocalLeaves(): LeaveRequest[] {
  try {
    const raw = localStorage.getItem(LEAVES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalLeaves(leaves: LeaveRequest[]): void {
  try {
    localStorage.setItem(LEAVES_KEY, JSON.stringify(leaves));
  } catch {
    try {
      const compact = leaves.map((l) => ({
        ...l,
        evidenceUrl: l.evidenceUrl.startsWith('data:') ? '' : l.evidenceUrl,
      }));
      localStorage.setItem(LEAVES_KEY, JSON.stringify(compact));
    } catch {
      // Ignore if browser storage is completely full
    }
  }
}
