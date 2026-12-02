import React, { useCallback, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  CalendarPlus,
  Clock,
  History,
  LayoutDashboard,
  Lock,
  Settings,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  AppTab,
  AttendanceRecord,
  Employee,
  LeaveDurationMode,
  LeaveRequest,
  LeaveType,
  PendingConfirmation,
  StoreSettings,
} from './types/app';
import {
  loadLocalAttendance,
  loadLocalLeaves,
  loadLocalSettings,
  saveLocalAttendance,
  saveLocalLeaves,
  saveLocalSettings,
} from './services/storageService';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/googleAuth';
import {
  ensurePhotoFolder,
  ensureWorkspaceSpreadsheet,
  readAttendanceFromSheet,
  readLeavesFromSheet,
  readSettingsFromSheet,
  sendGmailNotification,
  uploadPhotoToDrive,
  writeAttendanceLogToSheet,
  writeLeaveRequestsToSheet,
  writeSettingsToSheet,
} from './services/googleWorkspace';
import { getLocalDateKey, getLocalTimeHHMM } from './utils/geoAndTime';
import { CheckInView } from './components/CheckInView';
import { LeaveRequestView } from './components/LeaveRequestView';
import { MyHistoryView } from './components/MyHistoryView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { SettingsView } from './components/SettingsView';
import { ConfirmActionModal } from './components/ConfirmActionModal';
import { PhotoViewerModal } from './components/PhotoViewerModal';
import { AdminPinGate } from './components/AdminPinGate';
import saPloenEmblem from './assets/images/sa_ploen_emblem_1796187671328.jpg';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('checkin');
  const [settings, setSettings] = useState<StoreSettings>(() => loadLocalSettings());
  const [attendance, setAttendance] = useState<AttendanceRecord[]>(() =>
    loadLocalAttendance()
  );
  const [leaves, setLeaves] = useState<LeaveRequest[]>(() => loadLocalLeaves());

  // Admin unlock state (session only; auto-locked when non-owner Google account signs in)
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [showOwnerModal, setShowOwnerModal] = useState(false);

  // Google Workspace Auth state (token stays strictly in-memory inside googleAuth.ts)
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [isGoogleConnected, setIsGoogleConnected] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Modals & Toast
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null);
  const [photoModal, setPhotoModal] = useState<{ url: string; title: string } | null>(
    null
  );
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const unsub = initAuth(
      (user) => {
        setGoogleUser(user);
        setIsGoogleConnected(true);
      },
      (user) => {
        setGoogleUser(user);
        setIsGoogleConnected(false);
      }
    );
    return () => unsub();
  }, []);

  // Ensure admin screen locks if a non-owner Google user logs in
  const isNonOwnerGoogleSignedIn = Boolean(
    googleUser?.email &&
      settings.ownerEmail &&
      googleUser.email.toLowerCase() !== settings.ownerEmail.toLowerCase()
  );

  useEffect(() => {
    if (isNonOwnerGoogleSignedIn) {
      setIsAdminUnlocked(false);
    }
  }, [isNonOwnerGoogleSignedIn]);

  // Keep employees strictly on employee-accessible tabs
  useEffect(() => {
    if (!isAdminUnlocked && (activeTab === 'admin' || activeTab === 'settings')) {
      setActiveTab('checkin');
    }
  }, [isAdminUnlocked, activeTab]);

  const updateSettingsState = (next: StoreSettings) => {
    setSettings(next);
    saveLocalSettings(next);
  };

  const updateAttendanceState = (next: AttendanceRecord[]) => {
    setAttendance(next);
    saveLocalAttendance(next);
  };

  const updateLeavesState = (next: LeaveRequest[]) => {
    setLeaves(next);
    saveLocalLeaves(next);
  };

  const ensureSheetReady = async (
    token: string
  ): Promise<{ spreadsheetId: string; driveFolderId: string }> => {
    const { spreadsheetId } = await ensureWorkspaceSpreadsheet(
      token,
      settings.spreadsheetId || undefined
    );
    const driveFolderId = await ensurePhotoFolder(
      token,
      settings.driveFolderId || undefined
    );
    if (
      spreadsheetId !== settings.spreadsheetId ||
      driveFolderId !== settings.driveFolderId
    ) {
      updateSettingsState({
        ...settings,
        spreadsheetId,
        driveFolderId,
      });
    }
    return { spreadsheetId, driveFolderId };
  };

  const runAutoSetupSheet = async (token: string) => {
    setIsSyncing(true);
    try {
      const { spreadsheetId, driveFolderId } = await ensureSheetReady(token);
      const baseSettings = { ...settings, spreadsheetId, driveFolderId };
      const remoteSettings = await readSettingsFromSheet(
        token,
        spreadsheetId,
        baseSettings
      );
      if (remoteSettings && remoteSettings.employees.length > 0) {
        updateSettingsState(remoteSettings);
        const remoteAttendance = await readAttendanceFromSheet(
          token,
          spreadsheetId,
          remoteSettings.employees
        );
        const remoteLeaves = await readLeavesFromSheet(
          token,
          spreadsheetId,
          remoteSettings.employees
        );
        if (remoteAttendance.length > 0) updateAttendanceState(remoteAttendance);
        if (remoteLeaves.length > 0) updateLeavesState(remoteLeaves);
      } else {
        await writeSettingsToSheet(token, spreadsheetId, baseSettings);
        if (attendance.length > 0) {
          await writeAttendanceLogToSheet(token, spreadsheetId, attendance);
        }
        if (leaves.length > 0) {
          await writeLeaveRequestsToSheet(token, spreadsheetId, leaves);
        }
      }
      showToast('success', 'สร้างและเชื่อมต่อ Google Sheet 3 แท็บสำเร็จ');
    } catch (err: any) {
      showToast('error', err?.message || 'เกิดข้อผิดพลาดในการสร้าง Google Sheet');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      const { user, accessToken } = await googleSignIn();
      setGoogleUser(user);
      setIsGoogleConnected(true);
      showToast('success', `เชื่อมต่อบัญชี Google (${user.email}) สำเร็จ`);

      // Immediately offer to create/connect the 3-tab Google Sheet right after sign-in
      if (!settings.spreadsheetId) {
        setConfirmation({
          title: 'สร้างไฟล์ Google Sheets 3 แท็บอัตโนมัติ',
          description:
            'ต้องการสร้างไฟล์ "Sa-Ploen_Attendance_System" พร้อมแท็บ Attendance_Log, Leave_Requests และ Settings ในบัญชี Google ของคุณตอนนี้เลยหรือไม่?',
          details: [
            `บัญชี Google: ${user.email}`,
            'สร้างแท็บ Attendance_Log, Leave_Requests และ Settings อัตโนมัติ',
            'สร้างโฟลเดอร์ Sa-Ploen_Verification_Photos ใน Google Drive',
          ],
          confirmLabel: 'สร้าง Google Sheet เลย',
          onConfirm: async () => {
            await runAutoSetupSheet(accessToken);
          },
        });
      }
    } catch (err: any) {
      showToast('error', err?.message || 'ไม่สามารถเข้าสู่ระบบ Google ได้');
    }
  };

  const handleGoogleSignOut = async () => {
    await logout();
    setGoogleUser(null);
    setIsGoogleConnected(false);
    showToast('success', 'ออกจากระบบ Google Workspace แล้ว');
  };

  const handleSetupOrSyncSheet = async (direction: 'auto' | 'pull' | 'push') => {
    const token = await getAccessToken();
    if (!token) {
      showToast('error', 'กรุณา Sign in with Google ก่อนซิงค์ข้อมูล');
      return;
    }

    const actionLabels = {
      auto: {
        title: 'สร้าง / เชื่อมต่อ Google Sheets 3 แท็บอัตโนมัติ',
        description:
          'ระบบจะตรวจสอบหรือสร้างไฟล์ "Sa-Ploen_Attendance_System" พร้อมแท็บ Attendance_Log, Leave_Requests และ Settings ใน Google Sheets ของคุณ',
      },
      pull: {
        title: 'ดึงข้อมูลล่าสุดจาก Google Sheets',
        description:
          'ข้อมูลในเครื่องปัจจุบันจะถูกอัปเดตให้ตรงกับข้อมูลในแท็บ Settings, Attendance_Log และ Leave_Requests บน Google Sheets',
      },
      push: {
        title: 'ส่งข้อมูลทั้งหมดขึ้น Google Sheets',
        description:
          'ระบบจะเขียนทับข้อมูลในแท็บ Settings, Attendance_Log และ Leave_Requests บน Google Sheets ด้วยข้อมูลล่าสุดจากหน้าเว็บ',
      },
    };

    setConfirmation({
      title: actionLabels[direction].title,
      description: actionLabels[direction].description,
      confirmLabel: 'ยืนยันดำเนินการ',
      onConfirm: async () => {
        if (direction === 'auto') {
          await runAutoSetupSheet(token);
          return;
        }
        setIsSyncing(true);
        try {
          const { spreadsheetId, driveFolderId } = await ensureSheetReady(token);
          const baseSettings = { ...settings, spreadsheetId, driveFolderId };

          if (direction === 'pull') {
            const remoteSettings = await readSettingsFromSheet(
              token,
              spreadsheetId,
              baseSettings
            );
            const activeSettings = remoteSettings || baseSettings;
            updateSettingsState(activeSettings);

            const remoteAttendance = await readAttendanceFromSheet(
              token,
              spreadsheetId,
              activeSettings.employees
            );
            const remoteLeaves = await readLeavesFromSheet(
              token,
              spreadsheetId,
              activeSettings.employees
            );
            updateAttendanceState(remoteAttendance);
            updateLeavesState(remoteLeaves);
            showToast('success', 'ดึงข้อมูลจาก Google Sheets ทั้ง 3 แท็บเรียบร้อยแล้ว');
          } else if (direction === 'push') {
            await writeSettingsToSheet(token, spreadsheetId, baseSettings);
            await writeAttendanceLogToSheet(token, spreadsheetId, attendance);
            await writeLeaveRequestsToSheet(token, spreadsheetId, leaves);
            showToast('success', 'ส่งข้อมูลขึ้น Google Sheets ทั้ง 3 แท็บเรียบร้อยแล้ว');
          }
        } catch (err: any) {
          showToast('error', err?.message || 'เกิดข้อผิดพลาดในการซิงค์ Google Sheets');
        } finally {
          setIsSyncing(false);
        }
      },
    });
  };

  const handleSaveSettings = async (updated: StoreSettings) => {
    const token = await getAccessToken();
    if (!token) {
      updateSettingsState(updated);
      showToast('success', 'บันทึกการตั้งค่าร้านในเครื่องเรียบร้อยแล้ว');
      return;
    }

    setConfirmation({
      title: 'บันทึกการตั้งค่าลง Google Sheets',
      description:
        'ยืนยันอัปเดตเวลาทำการ รัศมี และรายชื่อพนักงานลงในแท็บ Settings ของ Google Sheets หรือไม่?',
      details: [
        `พิกัดร้าน (ล็อกค่า): ${updated.storeLat}, ${updated.storeLng} (รัศมี ${updated.radiusMeters} ม.)`,
        `เวลาทำการ: ${updated.workStartTime} - ${updated.workEndTime} น. (สายตั้งแต่ ${updated.lateAfterTime} น.)`,
        `จำนวนพนักงาน: ${updated.employees.length} คน`,
      ],
      confirmLabel: 'บันทึกและอัปเดต Sheets',
      onConfirm: async () => {
        try {
          const { spreadsheetId, driveFolderId } = await ensureSheetReady(token);
          const merged = { ...updated, spreadsheetId, driveFolderId };
          updateSettingsState(merged);
          await writeSettingsToSheet(token, spreadsheetId, merged);
          showToast('success', 'บันทึกการตั้งค่าลงเครื่องและ Google Sheets เรียบร้อยแล้ว');
        } catch (err: any) {
          updateSettingsState(updated);
          showToast('error', err?.message || 'บันทึกในเครื่องแล้ว แต่ไม่สามารถอัปเดต Sheets ได้');
        }
      },
    });
  };

  const handleSubmitCheckIn = async (payload: {
    employee: Employee;
    date: string;
    time: string;
    coords: string;
    distance: number;
    lateStatus: string;
    lateMinutes: number;
    photoDataUrl: string;
    photoBlob: Blob;
  }) => {
    const token = await getAccessToken();

    const saveLocalOnly = (photoUrl: string) => {
      const record: AttendanceRecord = {
        id: `att_${Date.now()}`,
        date: payload.date,
        employeeId: payload.employee.id,
        employeeName: payload.employee.name,
        checkInTime: payload.time,
        checkInCoords: payload.coords,
        checkInDistance: payload.distance,
        lateStatus: payload.lateStatus,
        lateMinutes: payload.lateMinutes,
        checkOutTime: '',
        checkOutCoords: '',
        checkOutDistance: null,
        totalHours: null,
        checkInPhotoUrl: photoUrl,
        checkOutPhotoUrl: '',
        recordType: 'work',
        note: '',
      };
      const next = [record, ...attendance];
      updateAttendanceState(next);
      return next;
    };

    if (!token) {
      saveLocalOnly(payload.photoDataUrl);
      showToast(
        'success',
        `ลงเวลาเข้างานของ ${payload.employee.name} สำเร็จ (${payload.lateStatus})`
      );
      return;
    }

    setConfirmation({
      title: 'ยืนยันลงเวลาเข้างาน (Check-in) ไปยัง Google Workspace',
      description:
        'ระบบจะอัปโหลดรูปถ่ายยืนยันตัวตนไปยัง Google Drive และบันทึกเวลาลงในแท็บ Attendance_Log ของ Google Sheets',
      details: [
        `พนักงาน: ${payload.employee.name}`,
        `เวลาเข้างาน: ${payload.time} (${payload.lateStatus})`,
        `ระยะห่างจากร้าน: ${payload.distance} เมตร`,
      ],
      confirmLabel: 'ยืนยันเข้างาน',
      onConfirm: async () => {
        try {
          const { spreadsheetId, driveFolderId } = await ensureSheetReady(token);
          const fileName = `checkin_${payload.date}_${payload.employee.name}_${payload.time.replace(/:/g, '-')}.jpg`;
          const uploaded = await uploadPhotoToDrive(
            token,
            driveFolderId,
            payload.photoBlob,
            fileName
          );
          const next = saveLocalOnly(uploaded.webViewLink);
          await writeAttendanceLogToSheet(token, spreadsheetId, next);
          showToast(
            'success',
            `บันทึกเข้างานและอัปโหลดรูปไปยัง Google Drive สำเร็จ (${payload.lateStatus})`
          );
        } catch (err: any) {
          saveLocalOnly(payload.photoDataUrl);
          showToast(
            'error',
            err?.message || 'บันทึกในเครื่องแล้ว แต่ไม่สามารถส่งขึ้น Google Sheets ได้'
          );
        }
      },
    });
  };

  const handleSubmitCheckOut = async (payload: {
    existingRecord: AttendanceRecord;
    employee: Employee;
    time: string;
    coords: string;
    distance: number;
    totalHours: number;
    photoDataUrl: string;
    photoBlob: Blob;
  }) => {
    const token = await getAccessToken();

    const saveLocalCheckout = (photoUrl: string) => {
      const next = attendance.map((rec) =>
        rec.id === payload.existingRecord.id
          ? {
              ...rec,
              checkOutTime: payload.time,
              checkOutCoords: payload.coords,
              checkOutDistance: payload.distance,
              totalHours: payload.totalHours,
              checkOutPhotoUrl: photoUrl,
            }
          : rec
      );
      updateAttendanceState(next);
      return next;
    };

    if (!token) {
      saveLocalCheckout(payload.photoDataUrl);
      showToast(
        'success',
        `ลงเวลาออกงานสำเร็จ · ชั่วโมงทำงานรวม ${payload.totalHours.toFixed(2)} ชม.`
      );
      return;
    }

    setConfirmation({
      title: 'ยืนยันลงเวลาออกงาน (Check-out) ไปยัง Google Workspace',
      description:
        'ระบบจะอัปโหลดรูปถ่ายออกงานไปยัง Google Drive และอัปเดตชั่วโมงทำงานรวมลงในแท็บ Attendance_Log',
      details: [
        `พนักงาน: ${payload.employee.name}`,
        `เวลาออกงาน: ${payload.time}`,
        `ชั่วโมงทำงานรวม: ${payload.totalHours.toFixed(2)} ชั่วโมง`,
      ],
      confirmLabel: 'ยืนยันออกงาน',
      onConfirm: async () => {
        try {
          const { spreadsheetId, driveFolderId } = await ensureSheetReady(token);
          const fileName = `checkout_${payload.existingRecord.date}_${payload.employee.name}_${payload.time.replace(/:/g, '-')}.jpg`;
          const uploaded = await uploadPhotoToDrive(
            token,
            driveFolderId,
            payload.photoBlob,
            fileName
          );
          const next = saveLocalCheckout(uploaded.webViewLink);
          await writeAttendanceLogToSheet(token, spreadsheetId, next);
          showToast(
            'success',
            `ลงเวลาออกงานและอัปเดต Google Sheets สำเร็จ (${payload.totalHours.toFixed(2)} ชม.)`
          );
        } catch (err: any) {
          saveLocalCheckout(payload.photoDataUrl);
          showToast(
            'error',
            err?.message || 'บันทึกออกงานในเครื่องแล้ว แต่ไม่สามารถอัปเดต Sheets ได้'
          );
        }
      },
    });
  };

  const handleSubmitLeave = async (payload: {
    employee: Employee;
    leaveType: LeaveType;
    durationMode: LeaveDurationMode;
    durationModeLabel: string;
    startDate: string;
    endDate: string;
    dateRangeLabel: string;
    timeRangeLabel: string;
    amountLabel: string;
    amountHours: number;
    amountDays: number;
    reason: string;
    evidenceDataUrl: string;
    evidenceBlob: Blob | null;
    notifyByEmail: boolean;
  }) => {
    const token = await getAccessToken();
    const submittedAt = `${getLocalDateKey()} ${getLocalTimeHHMM()}`;

    const saveLocalLeave = (evidenceUrl: string) => {
      const item: LeaveRequest = {
        id: `lv_${Date.now()}`,
        submittedAt,
        employeeId: payload.employee.id,
        employeeName: payload.employee.name,
        leaveType: payload.leaveType,
        durationMode: payload.durationMode,
        durationModeLabel: payload.durationModeLabel,
        startDate: payload.startDate,
        endDate: payload.endDate,
        dateRangeLabel: payload.dateRangeLabel,
        timeRangeLabel: payload.timeRangeLabel,
        amountLabel: payload.amountLabel,
        amountHours: payload.amountHours,
        amountDays: payload.amountDays,
        reason: payload.reason,
        evidenceUrl,
        status: 'รออนุมัติ',
        reviewerNote: '',
      };
      const next = [item, ...leaves];
      updateLeavesState(next);
      return next;
    };

    if (!token) {
      saveLocalLeave(payload.evidenceDataUrl);
      showToast('success', 'ส่งคำขอแจ้งลางานเรียบร้อยแล้ว (สถานะ: รออนุมัติ)');
      return;
    }

    const details = [
      `พนักงาน: ${payload.employee.name}`,
      `ประเภท/รูปแบบ: ${payload.leaveType} · ${payload.durationModeLabel} (${payload.amountLabel})`,
      `วันที่: ${payload.dateRangeLabel} (${payload.timeRangeLabel})`,
    ];
    if (payload.evidenceBlob) details.push('อัปโหลดรูปหลักฐานไปยัง Google Drive');
    if (payload.notifyByEmail && settings.ownerEmail) {
      details.push(`ส่งอีเมลแจ้งเตือนผ่าน Gmail ไปยัง ${settings.ownerEmail}`);
    }

    setConfirmation({
      title: 'ยืนยันส่งคำขอแจ้งลางานไปยัง Google Sheets',
      description:
        'ระบบจะบันทึกใบลาลงในแท็บ Leave_Requests ของ Google Sheets' +
        (payload.notifyByEmail && settings.ownerEmail
          ? ' และส่งอีเมลแจ้งเจ้าของร้านผ่าน Gmail'
          : ''),
      details,
      confirmLabel: 'ยืนยันส่งใบลา',
      onConfirm: async () => {
        try {
          const { spreadsheetId, driveFolderId } = await ensureSheetReady(token);
          let finalEvidenceUrl = payload.evidenceDataUrl;
          if (payload.evidenceBlob) {
            const uploaded = await uploadPhotoToDrive(
              token,
              driveFolderId,
              payload.evidenceBlob,
              `leave_${payload.startDate}_${payload.employee.name}.jpg`
            );
            finalEvidenceUrl = uploaded.webViewLink;
          }
          const next = saveLocalLeave(finalEvidenceUrl);
          await writeLeaveRequestsToSheet(token, spreadsheetId, next);

          if (payload.notifyByEmail && settings.ownerEmail) {
            await sendGmailNotification(token, {
              to: settings.ownerEmail,
              subject: `[สระเพลิน] คำขอ${payload.leaveType}จาก ${payload.employee.name}`,
              bodyText: [
                `เรียนเจ้าของร้านสระเพลิน`,
                ``,
                `พนักงาน: ${payload.employee.name}`,
                `ประเภทการลา: ${payload.leaveType}`,
                `รูปแบบ: ${payload.durationModeLabel} (${payload.amountLabel})`,
                `วันที่: ${payload.dateRangeLabel}`,
                `ช่วงเวลา: ${payload.timeRangeLabel}`,
                `เหตุผล: ${payload.reason}`,
                finalEvidenceUrl.startsWith('http') ? `ลิงก์หลักฐาน: ${finalEvidenceUrl}` : '',
                ``,
                `กรุณาเข้าตรวจสอบและอนุมัติในแดชบอร์ดร้านสระเพลิน`,
              ]
                .filter(Boolean)
                .join('\n'),
            });
          }

          showToast('success', 'ส่งคำขอแจ้งลางานและบันทึกลง Google Sheets เรียบร้อยแล้ว');
        } catch (err: any) {
          saveLocalLeave(payload.evidenceDataUrl);
          showToast(
            'error',
            err?.message || 'บันทึกคำขอในเครื่องแล้ว แต่ไม่สามารถส่งขึ้น Google Sheets ได้'
          );
        }
      },
    });
  };

  const handleReviewLeave = async (
    leave: LeaveRequest,
    decision: 'อนุมัติแล้ว' | 'ไม่อนุมัติ',
    reviewerNote: string
  ) => {
    const token = await getAccessToken();
    const targetEmp = settings.employees.find((e) => e.id === leave.employeeId);
    const applyLocal = () => {
      const next = leaves.map((l) =>
        l.id === leave.id ? { ...l, status: decision, reviewerNote } : l
      );
      updateLeavesState(next);
      return next;
    };

    if (!token) {
      applyLocal();
      showToast('success', `อัปเดตสถานะใบลาเป็น "${decision}" เรียบร้อยแล้ว`);
      return;
    }

    const details = [
      `พนักงาน: ${leave.employeeName}`,
      `รายการ: ${leave.leaveType} (${leave.dateRangeLabel} · ${leave.amountLabel})`,
      `ผลการพิจารณา: ${decision}`,
    ];
    if (targetEmp?.email) {
      details.push(`ส่งอีเมลแจ้งผลไปยัง ${targetEmp.email} ผ่าน Gmail`);
    }

    setConfirmation({
      title: `ยืนยัน${decision === 'อนุมัติแล้ว' ? 'อนุมัติ' : 'ไม่อนุมัติ'}คำขอลา`,
      description:
        'ระบบจะอัปเดตสถานะคำขอลาในแท็บ Leave_Requests ของ Google Sheets' +
        (targetEmp?.email ? ' และส่งอีเมลแจ้งพนักงานผ่าน Gmail' : ''),
      details,
      isDestructive: decision === 'ไม่อนุมัติ',
      confirmLabel: decision === 'อนุมัติแล้ว' ? 'ยืนยันอนุมัติ' : 'ยืนยันไม่อนุมัติ',
      onConfirm: async () => {
        const next = applyLocal();
        try {
          const { spreadsheetId } = await ensureSheetReady(token);
          await writeLeaveRequestsToSheet(token, spreadsheetId, next);
          if (targetEmp?.email) {
            await sendGmailNotification(token, {
              to: targetEmp.email,
              subject: `[สระเพลิน] แจ้งผลการพิจารณาคำขอ${leave.leaveType}: ${decision}`,
              bodyText: [
                `สวัสดีคุณ ${leave.employeeName}`,
                ``,
                `คำขอ${leave.leaveType} (${leave.dateRangeLabel} · ${leave.amountLabel})`,
                `สถานะ: ${decision}`,
                reviewerNote ? `หมายเหตุ: ${reviewerNote}` : '',
              ]
                .filter(Boolean)
                .join('\n'),
            });
          }
          showToast('success', `อัปเดตสถานะใบลา "${decision}" ลง Google Sheets เรียบร้อยแล้ว`);
        } catch (err: any) {
          showToast('error', err?.message || 'อัปเดตในเครื่องแล้ว แต่ไม่สามารถซิงค์ Sheets ได้');
        }
      },
    });
  };

  const handleMarkAbsent = async (employee: Employee, date: string, note: string) => {
    const token = await getAccessToken();

    const applyLocal = () => {
      const record: AttendanceRecord = {
        id: `abs_${Date.now()}`,
        date,
        employeeId: employee.id,
        employeeName: employee.name,
        checkInTime: '-',
        checkInCoords: '-',
        checkInDistance: null,
        lateStatus: 'ขาดงาน',
        lateMinutes: 0,
        checkOutTime: '-',
        checkOutCoords: '-',
        checkOutDistance: null,
        totalHours: 0,
        checkInPhotoUrl: '',
        checkOutPhotoUrl: '',
        recordType: 'absent',
        note,
      };
      const next = [record, ...attendance];
      updateAttendanceState(next);
      return next;
    };

    if (!token) {
      applyLocal();
      showToast('success', `บันทึกขาดงานของ ${employee.name} วันที่ ${date} แล้ว`);
      return;
    }

    setConfirmation({
      title: 'ยืนยันบันทึกพนักงานขาดงาน (Absent)',
      description:
        'ระบบจะเพิ่มบันทึกสถานะ "ขาดงาน" ลงในแท็บ Attendance_Log ของ Google Sheets',
      details: [`พนักงาน: ${employee.name}`, `วันที่: ${date}`, `หมายเหตุ: ${note}`],
      isDestructive: true,
      confirmLabel: 'ยืนยันบันทึกขาดงาน',
      onConfirm: async () => {
        const next = applyLocal();
        try {
          const { spreadsheetId } = await ensureSheetReady(token);
          await writeAttendanceLogToSheet(token, spreadsheetId, next);
          showToast('success', 'บันทึกขาดงานลง Google Sheets เรียบร้อยแล้ว');
        } catch (err: any) {
          showToast('error', err?.message || 'บันทึกในเครื่องแล้ว แต่ไม่สามารถอัปเดต Sheets ได้');
        }
      },
    });
  };

  const handleSaveManualAttendance = async (payload: {
    editingRecordId?: string;
    employee: Employee;
    date: string;
    recordType: 'work' | 'absent';
    checkInTime: string;
    checkOutTime: string;
    lateStatus: string;
    lateMinutes: number;
    totalHours: number | null;
    note: string;
  }) => {
    const token = await getAccessToken();
    const isEdit = Boolean(payload.editingRecordId);

    const buildRecord = (existing?: AttendanceRecord): AttendanceRecord => {
      if (payload.recordType === 'absent') {
        return {
          id: existing?.id || `abs_${Date.now()}`,
          date: payload.date,
          employeeId: payload.employee.id,
          employeeName: payload.employee.name,
          checkInTime: '-',
          checkInCoords: '-',
          checkInDistance: null,
          lateStatus: 'ขาดงาน',
          lateMinutes: 0,
          checkOutTime: '-',
          checkOutCoords: '-',
          checkOutDistance: null,
          totalHours: 0,
          checkInPhotoUrl: '',
          checkOutPhotoUrl: '',
          recordType: 'absent',
          note: payload.note,
        };
      }

      const preservedInCoords =
        existing &&
        existing.recordType === 'work' &&
        existing.checkInCoords &&
        existing.checkInCoords !== '-'
          ? existing.checkInCoords
          : 'บันทึก/แก้ไขโดยเจ้าของร้าน';
      const preservedOutCoords = payload.checkOutTime
        ? existing &&
          existing.recordType === 'work' &&
          existing.checkOutCoords &&
          existing.checkOutCoords !== '-'
          ? existing.checkOutCoords
          : 'บันทึก/แก้ไขโดยเจ้าของร้าน'
        : '';

      return {
        id: existing?.id || `att_${Date.now()}`,
        date: payload.date,
        employeeId: payload.employee.id,
        employeeName: payload.employee.name,
        checkInTime: payload.checkInTime,
        checkInCoords: preservedInCoords,
        checkInDistance:
          existing && existing.recordType === 'work' ? existing.checkInDistance : null,
        lateStatus: payload.lateStatus,
        lateMinutes: payload.lateMinutes,
        checkOutTime: payload.checkOutTime,
        checkOutCoords: preservedOutCoords,
        checkOutDistance:
          payload.checkOutTime && existing && existing.recordType === 'work'
            ? existing.checkOutDistance
            : null,
        totalHours: payload.totalHours,
        checkInPhotoUrl:
          existing && existing.recordType === 'work' ? existing.checkInPhotoUrl : '',
        checkOutPhotoUrl:
          payload.checkOutTime && existing && existing.recordType === 'work'
            ? existing.checkOutPhotoUrl
            : '',
        recordType: 'work',
        note: payload.note,
      };
    };

    const applyLocal = () => {
      let next: AttendanceRecord[];
      if (payload.editingRecordId) {
        next = attendance.map((rec) =>
          rec.id === payload.editingRecordId ? buildRecord(rec) : rec
        );
      } else {
        next = [buildRecord(), ...attendance];
      }
      updateAttendanceState(next);
      return next;
    };

    if (!token) {
      applyLocal();
      showToast(
        'success',
        isEdit
          ? `แก้ไขเวลาทำงานของ ${payload.employee.name} เรียบร้อยแล้ว`
          : `เพิ่มเวลาทำงานให้ ${payload.employee.name} เรียบร้อยแล้ว`
      );
      return;
    }

    const details = [
      `พนักงาน: ${payload.employee.name}`,
      `วันที่: ${payload.date}`,
      payload.recordType === 'absent'
        ? 'ประเภท: ขาดงาน'
        : `เวลาทำงาน: ${payload.checkInTime}${payload.checkOutTime ? ` - ${payload.checkOutTime}` : ' (ยังไม่ลงเวลาออก)'}`,
      payload.recordType === 'work' ? `สถานะ: ${payload.lateStatus}` : '',
      payload.note ? `หมายเหตุ: ${payload.note}` : '',
    ].filter(Boolean);

    setConfirmation({
      title: isEdit
        ? 'ยืนยันแก้ไขเวลาทำงานลง Google Sheets'
        : 'ยืนยันเพิ่มเวลาทำงานย้อนหลังลง Google Sheets',
      description:
        'ระบบจะอัปเดตบันทึกเวลาเข้า-ออกงานในแท็บ Attendance_Log ของ Google Sheets ให้ตรงกับข้อมูลที่แก้ไข',
      details,
      confirmLabel: 'ยืนยันบันทึกข้อมูล',
      onConfirm: async () => {
        const next = applyLocal();
        try {
          const { spreadsheetId } = await ensureSheetReady(token);
          await writeAttendanceLogToSheet(token, spreadsheetId, next);
          showToast(
            'success',
            isEdit
              ? 'แก้ไขเวลาทำงานและอัปเดต Google Sheets เรียบร้อยแล้ว'
              : 'เพิ่มเวลาทำงานและอัปเดต Google Sheets เรียบร้อยแล้ว'
          );
        } catch (err: any) {
          showToast('error', err?.message || 'บันทึกในเครื่องแล้ว แต่ไม่สามารถอัปเดต Sheets ได้');
        }
      },
    });
  };

  const handleDeleteAttendance = async (record: AttendanceRecord) => {
    const token = await getAccessToken();

    const applyLocal = () => {
      const next = attendance.filter((r) => r.id !== record.id);
      updateAttendanceState(next);
      return next;
    };

    if (!token) {
      applyLocal();
      showToast('success', `ลบบันทึกเวลาของ ${record.employeeName} วันที่ ${record.date} แล้ว`);
      return;
    }

    setConfirmation({
      title: 'ยืนยันลบบันทึกเวลาทำงาน',
      description:
        'ระบบจะลบรายการนี้ออกจากระบบและอัปเดตแท็บ Attendance_Log ใน Google Sheets',
      details: [
        `พนักงาน: ${record.employeeName}`,
        `วันที่: ${record.date}`,
        `เวลา: ${record.checkInTime}${record.checkOutTime ? ` - ${record.checkOutTime}` : ''}`,
      ],
      isDestructive: true,
      confirmLabel: 'ยืนยันลบรายการ',
      onConfirm: async () => {
        const next = applyLocal();
        try {
          const { spreadsheetId } = await ensureSheetReady(token);
          await writeAttendanceLogToSheet(token, spreadsheetId, next);
          showToast('success', 'ลบบันทึกเวลาและอัปเดต Google Sheets เรียบร้อยแล้ว');
        } catch (err: any) {
          showToast('error', err?.message || 'ลบในเครื่องแล้ว แต่ไม่สามารถอัปเดต Sheets ได้');
        }
      },
    });
  };

  const baseEmployeeNavItems: {
    id: AppTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'checkin', label: 'ลงเวลา', icon: Clock },
    { id: 'leave', label: 'แจ้งลางาน', icon: CalendarPlus },
    { id: 'history', label: 'ประวัติของฉัน', icon: History },
  ];

  const navItems = isAdminUnlocked
    ? [
        ...baseEmployeeNavItems,
        { id: 'admin' as AppTab, label: 'แดชบอร์ด', icon: LayoutDashboard },
        { id: 'settings' as AppTab, label: 'ตั้งค่าร้าน', icon: Settings },
      ]
    : baseEmployeeNavItems;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF7F2] text-[#2C221A]">
      {/* 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-[#E5DCCF]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('checkin')}
            className="flex items-center gap-2.5 text-base sm:text-lg font-semibold tracking-tight text-[#2C221A] whitespace-nowrap shrink-0"
          >
            <img
              src={saPloenEmblem}
              alt="โลโก้ร้านสระเพลิน"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-[#E5DCCF]"
            />
            <span>สระเพลิน · Sa-Ploen</span>
          </button>

          {/* Zone 2: Employee sees 3 links; Owner sees all 5 links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#756556]">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  activeTab === item.id
                    ? 'text-[#2C221A] border-[#8B6F4E]'
                    : 'border-transparent hover:text-[#2C221A]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Single Primary Action (Owner Lock / Unlock) */}
          <div className="flex items-center shrink-0">
            {isAdminUnlocked ? (
              <button
                type="button"
                onClick={() => {
                  setIsAdminUnlocked(false);
                  setActiveTab('checkin');
                  showToast('success', 'ล็อกโหมดเจ้าของร้านกลับเป็นมุมมองพนักงานแล้ว');
                }}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#FAF7F2] border border-[#D7CBB9] hover:bg-[#F3ECE2] text-xs font-medium text-[#5C4430] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Lock className="w-3.5 h-3.5 text-[#8B6F4E]" />
                <span>ล็อกโหมดเจ้าของ</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowOwnerModal(true)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#D7CBB9] bg-white hover:bg-[#FAF7F2] text-xs font-medium text-[#5C4430] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Lock className="w-3.5 h-3.5 text-[#8B6F4E]" />
                <span>เจ้าของร้าน</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-16 sm:top-20 right-4 left-4 sm:left-auto sm:max-w-md z-50">
          <div
            className={`px-4 py-3 rounded-xl border shadow-lg flex items-center justify-between gap-3 text-xs sm:text-sm ${
              toast.type === 'success'
                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
            }`}
          >
            <span className="font-medium">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 rounded-lg hover:bg-black/5 shrink-0"
              aria-label="ปิดการแจ้งเตือน"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10">
        {activeTab === 'checkin' && (
          <CheckInView
            settings={settings}
            attendance={attendance}
            onSubmitCheckIn={handleSubmitCheckIn}
            onSubmitCheckOut={handleSubmitCheckOut}
            onOpenSettings={() => setActiveTab('settings')}
            onOpenHistory={() => setActiveTab('history')}
            isOwnerMode={isAdminUnlocked}
          />
        )}

        {activeTab === 'leave' && (
          <LeaveRequestView
            settings={settings}
            leaves={leaves}
            isGoogleConnected={isGoogleConnected}
            onSubmitLeave={handleSubmitLeave}
            onViewPhoto={(url, title) => setPhotoModal({ url, title })}
          />
        )}

        {activeTab === 'history' && (
          <MyHistoryView
            settings={settings}
            attendance={attendance}
            leaves={leaves}
            onViewPhoto={(url, title) => setPhotoModal({ url, title })}
          />
        )}

        {activeTab === 'admin' && (
          <AdminDashboardView
            settings={settings}
            attendance={attendance}
            leaves={leaves}
            isAdminUnlocked={isAdminUnlocked}
            googleUser={googleUser}
            isGoogleConnected={isGoogleConnected}
            onUnlockAdmin={() => setIsAdminUnlocked(true)}
            onLockAdmin={() => setIsAdminUnlocked(false)}
            onGoogleSignIn={handleGoogleSignIn}
            onSetupOrSyncSheet={handleSetupOrSyncSheet}
            onReviewLeave={handleReviewLeave}
            onMarkAbsent={handleMarkAbsent}
            onSaveManualAttendance={handleSaveManualAttendance}
            onDeleteAttendance={handleDeleteAttendance}
            onViewPhoto={(url, title) => setPhotoModal({ url, title })}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            isAdminUnlocked={isAdminUnlocked}
            googleUser={googleUser}
            isGoogleConnected={isGoogleConnected}
            isSyncing={isSyncing}
            onUnlockAdmin={() => setIsAdminUnlocked(true)}
            onGoogleSignIn={handleGoogleSignIn}
            onGoogleSignOut={handleGoogleSignOut}
            onSetupOrSyncSheet={handleSetupOrSyncSheet}
            onSaveSettings={handleSaveSettings}
          />
        )}
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar */}
      <nav
        aria-label="เมนูหลักมือถือ"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E5DCCF] pb-safe"
      >
        <div
          className={`grid ${isAdminUnlocked ? 'grid-cols-5' : 'grid-cols-3'} h-16 items-center`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-full flex flex-col items-center justify-center gap-1 transition-colors px-1 ${
                  active ? 'text-[#8B6F4E]' : 'text-[#756556]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium whitespace-nowrap truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Owner PIN Unlock Modal */}
      {showOwnerModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowOwnerModal(false)}
        >
          <div
            className="relative w-full max-w-md"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowOwnerModal(false)}
              aria-label="ปิดหน้าต่างเจ้าของร้าน"
              className="absolute top-3 right-3 z-10 w-9 h-9 rounded-xl bg-[#FAF7F2] hover:bg-[#F3ECE2] text-[#5C4430] flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            {isNonOwnerGoogleSignedIn ? (
              <div className="bg-white border border-[#FECACA] rounded-2xl p-6 sm:p-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-semibold text-[#2C221A]">
                    บัญชี Google นี้ไม่ใช่เจ้าของร้าน
                  </h2>
                  <p className="text-xs text-[#756556] leading-relaxed">
                    ระบบจำกัดสิทธิ์เจ้าของร้านเฉพาะบัญชี{' '}
                    <span className="font-mono-tabular font-semibold text-[#2C221A]">
                      {settings.ownerEmail}
                    </span>{' '}
                    (ขณะนี้เชื่อมต่อเป็น {googleUser?.email})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleGoogleSignOut}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-sm font-medium text-[#2C221A] transition-colors"
                >
                  ออกจากระบบบัญชีนี้
                </button>
              </div>
            ) : (
              <AdminPinGate
                expectedPin={settings.adminPin}
                sectionLabel="เมนูเจ้าของร้านทั้งหมด (แดชบอร์ดและตั้งค่าร้าน)"
                onUnlock={() => {
                  setIsAdminUnlocked(true);
                  setShowOwnerModal(false);
                  setActiveTab('admin');
                  showToast('success', 'ปลดล็อกโหมดเจ้าของร้านเรียบร้อยแล้ว');
                }}
              />
            )}
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal for Workspace Mutations */}
      <ConfirmActionModal
        confirmation={confirmation}
        onClose={() => setConfirmation(null)}
      />

      {/* Verification Photo & Evidence Modal */}
      <PhotoViewerModal
        imageUrl={photoModal?.url ?? null}
        title={photoModal?.title}
        onClose={() => setPhotoModal(null)}
      />
    </div>
  );
}
