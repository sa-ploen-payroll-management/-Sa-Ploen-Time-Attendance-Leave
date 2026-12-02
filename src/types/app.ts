export type AppTab = 'checkin' | 'leave' | 'history' | 'admin' | 'settings';

export interface Employee {
  id: string;
  name: string;
  pin: string; // 4-digit PIN (owner-only; empty on public devices)
  pinHash?: string; // SHA-256 hash of employeeId:pin for employee verification
  role: string;
  email: string;
  active: boolean;
}

export interface StoreSettings {
  storeName: string;
  storeLat: number | null;
  storeLng: number | null;
  radiusMeters: number;
  workStartTime: string; // HH:mm e.g. "10:00"
  workEndTime: string; // HH:mm e.g. "20:00"
  lateAfterTime: string; // HH:mm e.g. "10:01"
  adminPin: string; // Owner-only; empty on public devices when loaded from public config
  adminPinHash?: string;
  ownerEmail: string;
  spreadsheetId: string;
  driveFolderId: string;
  employees: Employee[];
}

export interface AttendanceRecord {
  id: string;
  date: string; // YYYY-MM-DD
  employeeId: string;
  employeeName: string;
  checkInTime: string; // HH:mm:ss or "-"
  checkInCoords: string; // "lat, lng" or "-"
  checkInDistance: number | null;
  lateStatus: string; // "ปกติ" | "สาย X นาที" | "ขาดงาน"
  lateMinutes: number;
  checkOutTime: string; // HH:mm:ss or ""
  checkOutCoords: string;
  checkOutDistance: number | null;
  totalHours: number | null;
  checkInPhotoUrl: string;
  checkOutPhotoUrl: string;
  recordType: 'work' | 'absent';
  note: string;
}

export type LeaveType = 'ลากิจ' | 'ลาป่วย' | 'ลาพักร้อน';
export type LeaveDurationMode = 'full_day' | 'half_day' | 'hourly';
export type HalfDayPeriod = 'morning' | 'afternoon';
export type LeaveStatus = 'รออนุมัติ' | 'อนุมัติแล้ว' | 'ไม่อนุมัติ';

export interface LeaveRequest {
  id: string;
  submittedAt: string; // YYYY-MM-DD HH:mm
  employeeId: string;
  employeeName: string;
  leaveType: LeaveType;
  durationMode: LeaveDurationMode;
  durationModeLabel: string; // "ลาเต็มวัน" | "ลาครึ่งวัน" | "ลารายชั่วโมง"
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  dateRangeLabel: string;
  timeRangeLabel: string;
  amountLabel: string; // e.g. "2 วัน" or "0.5 วัน (5 ชม.)" or "2.5 ชั่วโมง"
  amountHours: number;
  amountDays: number;
  reason: string;
  evidenceUrl: string;
  status: LeaveStatus;
  reviewerNote: string;
}

export interface GeoPosition {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
}

export interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  details?: string[];
  isDestructive?: boolean;
  onConfirm: () => Promise<void> | void;
}
