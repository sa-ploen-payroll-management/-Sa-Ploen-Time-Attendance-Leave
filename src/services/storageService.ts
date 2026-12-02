import { AttendanceRecord, LeaveRequest, StoreSettings } from '../types/app';

const SETTINGS_KEY = 'saploen_store_settings_v1';
const ATTENDANCE_KEY = 'saploen_attendance_logs_v1';
const LEAVES_KEY = 'saploen_leave_requests_v1';

// Fixed official coordinates for Sa-Ploen สระเพลิน (ลาดปลาเค้า 50)
export const FIXED_STORE_LAT = 13.8455536;
export const FIXED_STORE_LNG = 100.6017911;
export const FIXED_STORE_ADDRESS =
  'Sa-Ploen สระเพลิน (ลาดปลาเค้า 50) 1/14 ห้อง A1 โครงการเคาท์ 50 ซ. ลาดปลาเค้า 50 แขวงจรเข้บัว ลาดพร้าว กรุงเทพมหานคร 10230';
export const FIXED_STORE_MAPS_URL =
  'https://www.google.com/maps/dir//Sa-Ploen+%E0%B8%AA%E0%B8%A3%E0%B8%B0%E0%B9%80%E0%B8%9E%E0%B8%A5%E0%B8%B4%E0%B8%99+(%E0%B8%A5%E0%B8%B2%E0%B8%94%E0%B8%9B%E0%B8%A5%E0%B8%B2%E0%B9%80%E0%B8%84%E0%B9%89%E0%B8%B2+50)+1%2F14+%E0%B8%AB%E0%B9%89%E0%B8%AD%E0%B8%87+A1+%E0%B9%82%E0%B8%84%E0%B8%A3%E0%B8%87%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B9%80%E0%B8%84%E0%B8%B2%E0%B8%97%E0%B9%8C+50+%E0%B8%8B.+%E0%B8%A5%E0%B8%B2%E0%B8%94%E0%B8%9B%E0%B8%A5%E0%B8%B2%E0%B9%80%E0%B8%84%E0%B9%89%E0%B8%B2+50+%E0%B9%81%E0%B8%82%E0%B8%A7%E0%B8%87%E0%B8%88%E0%B8%A3%E0%B9%80%E0%B8%82%E0%B9%89%E0%B8%9A%E0%B8%B1%E0%B8%A7+%E0%B8%A5%E0%B8%B2%E0%B8%94%E0%B8%9E%E0%B8%A3%E0%B9%89%E0%B8%B2%E0%B8%A7+%E0%B8%81%E0%B8%A3%E0%B8%B8%E0%B8%87%E0%B9%80%E0%B8%97%E0%B8%9E%E0%B8%A1%E0%B8%AB%E0%B8%B2%E0%B8%99%E0%B8%84%E0%B8%A3+10230/@13.8342012,100.6083957,15z/data=!4m8!4m7!1m0!1m5!1m1!1s0x30e29dcc2413d4f9:0xeeb4e6ff494bcda6!2m2!1d100.6017911!2d13.8455536';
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
  localStorage.setItem(ATTENDANCE_KEY, JSON.stringify(records));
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
  localStorage.setItem(LEAVES_KEY, JSON.stringify(leaves));
}
