import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from './firebaseClient';
import {
  AttendanceRecord,
  Employee,
  LeaveRequest,
  LeaveStatus,
  StoreSettings,
} from '../types/app';
import {
  DEFAULT_OWNER_EMAIL,
  FIXED_STORE_LAT,
  FIXED_STORE_LNG,
} from './storageService';
import { hashPin } from '../utils/geoAndTime';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface PublicStorePayload {
  storeName: string;
  storeLat: number;
  storeLng: number;
  radiusMeters: number;
  workStartTime: string;
  workEndTime: string;
  lateAfterTime: string;
  adminPinHash: string;
  employees: {
    id: string;
    name: string;
    role: string;
    active: boolean;
    pinHash: string;
  }[];
  updatedAt: string;
}

export interface PrivateStorePayload {
  adminPin: string;
  ownerEmail: string;
  spreadsheetId: string;
  driveFolderId: string;
  employees: Employee[];
  updatedAt: string;
}

function sanitizeId(raw: string, prefix: string): string {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `${prefix}_${Date.now()}`;
}

function clampString(value: string | undefined | null, maxLen: number): string {
  return (value ?? '').slice(0, maxLen);
}

function buildAttendancePayload(rec: AttendanceRecord): AttendanceRecord {
  return {
    id: sanitizeId(rec.id, 'att'),
    date: clampString(rec.date, 10),
    employeeId: clampString(rec.employeeId, 128),
    employeeName: clampString(rec.employeeName, 120),
    checkInTime: clampString(rec.checkInTime || '-', 20),
    checkInCoords: clampString(rec.checkInCoords || '-', 120),
    checkInDistance:
      typeof rec.checkInDistance === 'number' && !Number.isNaN(rec.checkInDistance)
        ? Math.max(0, Math.round(rec.checkInDistance))
        : null,
    lateStatus: clampString(rec.lateStatus || 'ปกติ', 60),
    lateMinutes:
      typeof rec.lateMinutes === 'number' && !Number.isNaN(rec.lateMinutes)
        ? Math.max(0, Math.min(1440, Math.round(rec.lateMinutes)))
        : 0,
    checkOutTime: clampString(rec.checkOutTime || '', 20),
    checkOutCoords: clampString(rec.checkOutCoords || '', 120),
    checkOutDistance:
      typeof rec.checkOutDistance === 'number' && !Number.isNaN(rec.checkOutDistance)
        ? Math.max(0, Math.round(rec.checkOutDistance))
        : null,
    totalHours:
      typeof rec.totalHours === 'number' && !Number.isNaN(rec.totalHours)
        ? Math.max(0, Math.min(24, Math.round(rec.totalHours * 100) / 100))
        : null,
    checkInPhotoUrl: clampString(rec.checkInPhotoUrl || '', 350000),
    checkOutPhotoUrl: clampString(rec.checkOutPhotoUrl || '', 350000),
    recordType: rec.recordType === 'absent' ? 'absent' : 'work',
    note: clampString(rec.note || '', 500),
  };
}

function buildLeavePayload(lv: LeaveRequest): LeaveRequest {
  return {
    id: sanitizeId(lv.id, 'lv'),
    submittedAt: clampString(lv.submittedAt, 40),
    employeeId: clampString(lv.employeeId, 128),
    employeeName: clampString(lv.employeeName, 120),
    leaveType: lv.leaveType,
    durationMode: lv.durationMode,
    durationModeLabel: clampString(lv.durationModeLabel, 60),
    startDate: clampString(lv.startDate, 20),
    endDate: clampString(lv.endDate, 20),
    dateRangeLabel: clampString(lv.dateRangeLabel, 120),
    timeRangeLabel: clampString(lv.timeRangeLabel, 120),
    amountLabel: clampString(lv.amountLabel, 60),
    amountHours: Math.max(0, Math.min(1000, Number(lv.amountHours) || 0)),
    amountDays: Math.max(0, Math.min(365, Number(lv.amountDays) || 0)),
    reason: clampString(lv.reason, 1000),
    evidenceUrl: clampString(lv.evidenceUrl || '', 350000),
    status: lv.status,
    reviewerNote: clampString(lv.reviewerNote || '', 500),
  };
}

export function subscribePublicStoreSettings(
  onData: (pub: PublicStorePayload | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'stores/saploen_public';
  return onSnapshot(
    doc(db, 'stores', 'saploen_public'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as PublicStorePayload);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );
}

export function subscribePrivateStoreSettings(
  onData: (priv: PrivateStorePayload | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'stores/saploen_private';
  return onSnapshot(
    doc(db, 'stores', 'saploen_private'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as PrivateStorePayload);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );
}

export async function getPrivateStoreConfigFromFirestore(): Promise<PrivateStorePayload | null> {
  try {
    const snap = await getDoc(doc(db, 'stores', 'saploen_private'));
    return snap.exists() ? (snap.data() as PrivateStorePayload) : null;
  } catch {
    return null;
  }
}

export function subscribeAttendanceLogs(
  onData: (records: AttendanceRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'attendance_logs';
  return onSnapshot(
    collection(db, 'attendance_logs'),
    (snap) => {
      const records = snap.docs.map((d) => d.data() as AttendanceRecord);
      records.sort((a, b) =>
        `${b.date}${b.checkInTime}`.localeCompare(`${a.date}${a.checkInTime}`)
      );
      onData(records);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );
}

export function subscribeLeaveRequests(
  onData: (leaves: LeaveRequest[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'leave_requests';
  return onSnapshot(
    collection(db, 'leave_requests'),
    (snap) => {
      const items = snap.docs.map((d) => d.data() as LeaveRequest);
      items.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged via handleFirestoreError
      }
    }
  );
}

export async function saveStoreConfigToFirestore(
  settings: StoreSettings
): Promise<void> {
  const nowIso = new Date().toISOString();
  const boundedEmployees = settings.employees.slice(0, 100);

  const publicEmployees = await Promise.all(
    boundedEmployees.map(async (emp) => ({
      id: sanitizeId(emp.id, 'emp'),
      name: clampString(emp.name, 120),
      role: clampString(emp.role || 'พนักงาน', 80),
      active: Boolean(emp.active),
      pinHash: emp.pin
        ? await hashPin(emp.id, emp.pin)
        : emp.pinHash || (await hashPin(emp.id, '0000')),
    }))
  );

  const privateEmployees: Employee[] = boundedEmployees.map((emp) => ({
    id: sanitizeId(emp.id, 'emp'),
    name: clampString(emp.name, 120),
    pin: clampString(emp.pin, 4),
    role: clampString(emp.role || 'พนักงาน', 80),
    email: clampString(emp.email || '', 200),
    active: Boolean(emp.active),
  }));

  const adminPin = clampString(settings.adminPin || '1234', 20);
  const adminPinHash = await hashPin('admin', adminPin);

  const publicPayload: PublicStorePayload = {
    storeName: clampString(settings.storeName || 'สระเพลิน (Sa-Ploen)', 120),
    storeLat: FIXED_STORE_LAT,
    storeLng: FIXED_STORE_LNG,
    radiusMeters: Math.max(1, Math.min(5000, Number(settings.radiusMeters) || 10)),
    workStartTime: clampString(settings.workStartTime || '10:00', 5),
    workEndTime: clampString(settings.workEndTime || '20:00', 5),
    lateAfterTime: clampString(settings.lateAfterTime || '10:01', 5),
    adminPinHash,
    employees: publicEmployees,
    updatedAt: nowIso,
  };

  const privatePayload: PrivateStorePayload = {
    adminPin,
    ownerEmail: clampString(settings.ownerEmail || DEFAULT_OWNER_EMAIL, 200),
    spreadsheetId: clampString(settings.spreadsheetId || '', 200),
    driveFolderId: clampString(settings.driveFolderId || '', 200),
    employees: privateEmployees,
    updatedAt: nowIso,
  };

  try {
    await setDoc(doc(db, 'stores', 'saploen_public'), publicPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'stores/saploen_public');
  }

  try {
    await setDoc(doc(db, 'stores', 'saploen_private'), privatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'stores/saploen_private');
  }
}

export async function createAttendanceInFirestore(
  record: AttendanceRecord
): Promise<void> {
  const payload = buildAttendancePayload(record);
  const path = `attendance_logs/${payload.id}`;
  try {
    await setDoc(doc(db, 'attendance_logs', payload.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function employeeCheckoutInFirestore(params: {
  recordId: string;
  checkOutTime: string;
  checkOutCoords: string;
  checkOutDistance: number | null;
  totalHours: number | null;
  checkOutPhotoUrl: string;
}): Promise<void> {
  const id = sanitizeId(params.recordId, 'att');
  const path = `attendance_logs/${id}`;
  try {
    await updateDoc(doc(db, 'attendance_logs', id), {
      checkOutTime: clampString(params.checkOutTime, 20),
      checkOutCoords: clampString(params.checkOutCoords, 120),
      checkOutDistance:
        typeof params.checkOutDistance === 'number'
          ? Math.max(0, Math.round(params.checkOutDistance))
          : null,
      totalHours:
        typeof params.totalHours === 'number'
          ? Math.max(0, Math.min(24, Math.round(params.totalHours * 100) / 100))
          : null,
      checkOutPhotoUrl: clampString(params.checkOutPhotoUrl || '', 350000),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function ownerSaveAttendanceInFirestore(
  record: AttendanceRecord
): Promise<void> {
  const payload = buildAttendancePayload(record);
  const path = `attendance_logs/${payload.id}`;
  try {
    await setDoc(doc(db, 'attendance_logs', payload.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAttendanceInFirestore(
  recordId: string
): Promise<void> {
  const id = sanitizeId(recordId, 'att');
  const path = `attendance_logs/${id}`;
  try {
    await deleteDoc(doc(db, 'attendance_logs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createLeaveInFirestore(leave: LeaveRequest): Promise<void> {
  const payload = buildLeavePayload(leave);
  const path = `leave_requests/${payload.id}`;
  try {
    await setDoc(doc(db, 'leave_requests', payload.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function reviewLeaveInFirestore(
  leaveId: string,
  status: LeaveStatus,
  reviewerNote: string
): Promise<void> {
  const id = sanitizeId(leaveId, 'lv');
  const path = `leave_requests/${id}`;
  try {
    await updateDoc(doc(db, 'leave_requests', id), {
      status,
      reviewerNote: clampString(reviewerNote || '', 500),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function ownerSaveLeaveInFirestore(leave: LeaveRequest): Promise<void> {
  const payload = buildLeavePayload(leave);
  const path = `leave_requests/${payload.id}`;
  try {
    await setDoc(doc(db, 'leave_requests', payload.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteLeaveInFirestore(leaveId: string): Promise<void> {
  const id = sanitizeId(leaveId, 'lv');
  const path = `leave_requests/${id}`;
  try {
    await deleteDoc(doc(db, 'leave_requests', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedStoreIfMissingInFirestore(
  settings: StoreSettings,
  localAttendance: AttendanceRecord[],
  localLeaves: LeaveRequest[]
): Promise<boolean> {
  try {
    const pubSnap = await getDoc(doc(db, 'stores', 'saploen_public'));
    if (pubSnap.exists()) {
      return false;
    }
    await saveStoreConfigToFirestore(settings);
    await Promise.all([
      ...localAttendance.map((rec) => ownerSaveAttendanceInFirestore(rec)),
      ...localLeaves.map((lv) => createLeaveInFirestore(lv)),
    ]);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'stores/saploen_public');
  }
}
