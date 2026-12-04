import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  LeaveStatus,
  LeaveType,
  PendingConfirmation,
  StoreSettings,
} from './types/app';
import {
  FIXED_STORE_LAT,
  FIXED_STORE_LNG,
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
import {
  createAttendanceInFirestore,
  createLeaveInFirestore,
  deleteAttendanceInFirestore,
  deleteLeaveInFirestore,
  employeeCheckoutInFirestore,
  getPrivateStoreConfigFromFirestore,
  ownerSaveAttendanceInFirestore,
  ownerSaveLeaveInFirestore,
  PrivateStorePayload,
  PublicStorePayload,
  reviewLeaveInFirestore,
  saveStoreConfigToFirestore,
  seedStoreIfMissingInFirestore,
  subscribeAttendanceLogs,
  subscribeLeaveRequests,
  subscribePrivateStoreSettings,
  subscribePublicStoreSettings,
} from './services/firestoreSync';
import {
  dataUrlToBlob,
  getLocalDateKey,
  getLocalTimeHHMM,
} from './utils/geoAndTime';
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
  const [isOffloadingPhotos, setIsOffloadingPhotos] = useState(false);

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

  const isVerifiedOwnerSession = Boolean(
    googleUser?.email &&
      googleUser.emailVerified &&
      googleUser.email.toLowerCase() ===
        (settings.ownerEmail || 'sa.ploen2026@gmail.com').toLowerCase()
  );

  const privateStoreRef = useRef<PrivateStorePayload | null>(null);
  const publicStoreRef = useRef<PublicStorePayload | null>(null);
  const lastSyncedAttSigRef = useRef<string>('');
  const lastSyncedLeaveSigRef = useRef<string>('');
  const sessionStartMsRef = useRef<number>(Date.now());
  const notifiedPendingLeaveIdsRef = useRef<Set<string>>(new Set());
  const isOffloadingPhotosRef = useRef(false);
  const failedOffloadKeysRef = useRef<Set<string>>(new Set());
  const attendanceRef = useRef<AttendanceRecord[]>(attendance);
  const leavesRef = useRef<LeaveRequest[]>(leaves);
  attendanceRef.current = attendance;
  leavesRef.current = leaves;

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

  const updateSettingsState = useCallback((next: StoreSettings) => {
    setSettings(next);
    saveLocalSettings(next);
  }, []);

  const updateAttendanceState = useCallback((next: AttendanceRecord[]) => {
    attendanceRef.current = next;
    setAttendance(next);
    saveLocalAttendance(next);
  }, []);

  const updateLeavesState = useCallback((next: LeaveRequest[]) => {
    leavesRef.current = next;
    setLeaves(next);
    saveLocalLeaves(next);
  }, []);

  // Real-time Firestore listeners for public store config, attendance logs, and leave requests (all devices)
  useEffect(() => {
    const unsubPublic = subscribePublicStoreSettings((pub) => {
      publicStoreRef.current = pub;
      if (!pub) return;
      const priv = privateStoreRef.current;
      setSettings((prev) => {
        const mergedEmployees: Employee[] = pub.employees.map((pubEmp) => {
          const privEmp = priv?.employees.find((e) => e.id === pubEmp.id);
          return {
            id: pubEmp.id,
            name: pubEmp.name,
            role: pubEmp.role,
            active: pubEmp.active,
            pinHash: pubEmp.pinHash,
            pin: privEmp?.pin || '',
            email: privEmp?.email || '',
          };
        });
        const next: StoreSettings = {
          ...prev,
          storeName: pub.storeName || prev.storeName,
          storeLat: FIXED_STORE_LAT,
          storeLng: FIXED_STORE_LNG,
          radiusMeters: pub.radiusMeters,
          workStartTime: pub.workStartTime,
          workEndTime: pub.workEndTime,
          lateAfterTime: pub.lateAfterTime,
          adminPinHash: pub.adminPinHash,
          adminPin: priv ? priv.adminPin : prev.adminPin === '1234' ? '' : prev.adminPin,
          employees: mergedEmployees,
        };
        saveLocalSettings(next);
        return next;
      });
    });

    const unsubAttendance = subscribeAttendanceLogs((records) => {
      if (records.length > 0 || publicStoreRef.current !== null) {
        updateAttendanceState(records);
      }
    });

    const unsubLeaves = subscribeLeaveRequests((items) => {
      if (items.length > 0 || publicStoreRef.current !== null) {
        updateLeavesState(items);
      }
    });

    return () => {
      unsubPublic();
      unsubAttendance();
      unsubLeaves();
    };
  }, [updateAttendanceState, updateLeavesState]);

  // Owner-only real-time listener for private credentials (raw PINs, emails, Sheets/Drive IDs)
  useEffect(() => {
    if (!isVerifiedOwnerSession) {
      privateStoreRef.current = null;
      return;
    }

    const unsubPrivate = subscribePrivateStoreSettings((priv) => {
      privateStoreRef.current = priv;
      if (!priv) return;
      setSettings((prev) => {
        const mergedEmployees: Employee[] = priv.employees.map((privEmp) => {
          const pubEmp = publicStoreRef.current?.employees.find(
            (e) => e.id === privEmp.id
          );
          return {
            ...privEmp,
            pinHash: pubEmp?.pinHash,
          };
        });
        const next: StoreSettings = {
          ...prev,
          adminPin: priv.adminPin || prev.adminPin,
          ownerEmail: priv.ownerEmail || prev.ownerEmail,
          spreadsheetId: priv.spreadsheetId || prev.spreadsheetId,
          driveFolderId: priv.driveFolderId || prev.driveFolderId,
          employees: mergedEmployees,
        };
        saveLocalSettings(next);
        return next;
      });
    });

    // If cloud store hasn't been initialized yet, push current local data once
    seedStoreIfMissingInFirestore(settings, attendance, leaves).catch(() => {
      // Errors logged in firestoreSync
    });

    return () => unsubPrivate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVerifiedOwnerSession]);

  const runOffloadInlinePhotosToDrive = useCallback(
    async (token: string, options?: { showNoopToast?: boolean }) => {
      if (isOffloadingPhotosRef.current) return;

      const pendingAtt = attendanceRef.current.filter(
        (r) =>
          (r.checkInPhotoUrl.startsWith('data:') &&
            !failedOffloadKeysRef.current.has(`${r.id}:in`)) ||
          (r.checkOutPhotoUrl.startsWith('data:') &&
            !failedOffloadKeysRef.current.has(`${r.id}:out`))
      );
      const pendingLeaves = leavesRef.current.filter(
        (l) =>
          l.evidenceUrl.startsWith('data:') &&
          !failedOffloadKeysRef.current.has(`lv:${l.id}`)
      );

      if (pendingAtt.length === 0 && pendingLeaves.length === 0) {
        if (options?.showNoopToast) {
          showToast('success', 'รูปภาพทั้งหมดถูกย้ายไปเก็บเป็นลิงก์ Google Drive เรียบร้อยแล้ว');
        }
        return;
      }

      isOffloadingPhotosRef.current = true;
      setIsOffloadingPhotos(true);
      let movedCount = 0;

      try {
        const driveFolderId = await ensurePhotoFolder(
          token,
          settings.driveFolderId || undefined
        );
        if (driveFolderId && driveFolderId !== settings.driveFolderId) {
          const nextSettings = { ...settings, driveFolderId };
          updateSettingsState(nextSettings);
          if (isVerifiedOwnerSession) {
            saveStoreConfigToFirestore(nextSettings).catch(() => undefined);
          }
        }

        const updatedAttMap = new Map<string, AttendanceRecord>();
        for (const rec of pendingAtt) {
          let nextCheckInUrl = rec.checkInPhotoUrl;
          let nextCheckOutUrl = rec.checkOutPhotoUrl;
          let changed = false;

          if (
            nextCheckInUrl.startsWith('data:') &&
            !failedOffloadKeysRef.current.has(`${rec.id}:in`)
          ) {
            const blob = dataUrlToBlob(nextCheckInUrl);
            if (blob) {
              try {
                const fileName = `checkin_${rec.date}_${rec.employeeName}_${(rec.checkInTime || '').replace(/:/g, '-')}_${rec.id}.jpg`;
                const uploaded = await uploadPhotoToDrive(
                  token,
                  driveFolderId,
                  blob,
                  fileName
                );
                nextCheckInUrl = uploaded.webViewLink;
                changed = true;
                movedCount += 1;
              } catch {
                failedOffloadKeysRef.current.add(`${rec.id}:in`);
              }
            } else {
              failedOffloadKeysRef.current.add(`${rec.id}:in`);
            }
          }

          if (
            nextCheckOutUrl.startsWith('data:') &&
            !failedOffloadKeysRef.current.has(`${rec.id}:out`)
          ) {
            const blob = dataUrlToBlob(nextCheckOutUrl);
            if (blob) {
              try {
                const fileName = `checkout_${rec.date}_${rec.employeeName}_${(rec.checkOutTime || '').replace(/:/g, '-')}_${rec.id}.jpg`;
                const uploaded = await uploadPhotoToDrive(
                  token,
                  driveFolderId,
                  blob,
                  fileName
                );
                nextCheckOutUrl = uploaded.webViewLink;
                changed = true;
                movedCount += 1;
              } catch {
                failedOffloadKeysRef.current.add(`${rec.id}:out`);
              }
            } else {
              failedOffloadKeysRef.current.add(`${rec.id}:out`);
            }
          }

          if (changed) {
            const updatedRec: AttendanceRecord = {
              ...rec,
              checkInPhotoUrl: nextCheckInUrl,
              checkOutPhotoUrl: nextCheckOutUrl,
            };
            await ownerSaveAttendanceInFirestore(updatedRec);
            updatedAttMap.set(updatedRec.id, updatedRec);
          }
        }

        if (updatedAttMap.size > 0) {
          const nextAttendance = attendanceRef.current.map(
            (r) => updatedAttMap.get(r.id) || r
          );
          updateAttendanceState(nextAttendance);
          if (settings.spreadsheetId) {
            await writeAttendanceLogToSheet(token, settings.spreadsheetId, nextAttendance);
          }
        }

        const updatedLeaveMap = new Map<string, LeaveRequest>();
        for (const lv of pendingLeaves) {
          if (
            lv.evidenceUrl.startsWith('data:') &&
            !failedOffloadKeysRef.current.has(`lv:${lv.id}`)
          ) {
            const blob = dataUrlToBlob(lv.evidenceUrl);
            if (blob) {
              try {
                const datePart = lv.startDate || lv.submittedAt.slice(0, 10) || 'leave';
                const fileName = `leave_${datePart}_${lv.employeeName}_${lv.id}.jpg`;
                const uploaded = await uploadPhotoToDrive(
                  token,
                  driveFolderId,
                  blob,
                  fileName
                );
                const updatedLv: LeaveRequest = {
                  ...lv,
                  evidenceUrl: uploaded.webViewLink,
                };
                await ownerSaveLeaveInFirestore(updatedLv);
                updatedLeaveMap.set(updatedLv.id, updatedLv);
                movedCount += 1;
              } catch {
                failedOffloadKeysRef.current.add(`lv:${lv.id}`);
              }
            } else {
              failedOffloadKeysRef.current.add(`lv:${lv.id}`);
            }
          }
        }

        if (updatedLeaveMap.size > 0) {
          const nextLeaves = leavesRef.current.map(
            (l) => updatedLeaveMap.get(l.id) || l
          );
          updateLeavesState(nextLeaves);
          if (settings.spreadsheetId) {
            await writeLeaveRequestsToSheet(token, settings.spreadsheetId, nextLeaves);
          }
        }

        if (movedCount > 0) {
          showToast(
            'success',
            `ย้ายรูปถ่าย ${movedCount} รูปเข้า Google Drive และเปลี่ยนเป็นลิงก์ประหยัดพื้นที่แล้ว`
          );
        } else if (options?.showNoopToast) {
          showToast('error', 'ไม่สามารถย้ายรูปบางรายการเข้า Google Drive ได้ กรุณาลองใหม่');
        }
      } catch (err: any) {
        if (options?.showNoopToast) {
          showToast('error', err?.message || 'เกิดข้อผิดพลาดในการย้ายรูปเข้า Google Drive');
        }
      } finally {
        isOffloadingPhotosRef.current = false;
        setIsOffloadingPhotos(false);
      }
    },
    [
      isVerifiedOwnerSession,
      settings,
      showToast,
      updateAttendanceState,
      updateLeavesState,
      updateSettingsState,
    ]
  );

  // Automatically mirror incoming real-time Firestore logs into Google Sheets, offload mobile photos to Drive, and send Gmail alerts when owner is connected
  useEffect(() => {
    if (!isGoogleConnected || !isVerifiedOwnerSession) {
      return;
    }

    const attSig = attendance
      .map(
        (r) =>
          `${r.id}|${r.date}|${r.checkInTime}|${r.checkOutTime}|${r.lateStatus}|${r.note}|${r.checkInPhotoUrl.startsWith('http') ? r.checkInPhotoUrl : r.checkInPhotoUrl ? 'inline' : ''}|${r.checkOutPhotoUrl.startsWith('http') ? r.checkOutPhotoUrl : r.checkOutPhotoUrl ? 'inline' : ''}`
      )
      .join(';');
    const leaveSig = leaves
      .map(
        (l) =>
          `${l.id}|${l.status}|${l.reviewerNote}|${l.submittedAt}|${l.evidenceUrl.startsWith('http') ? l.evidenceUrl : l.evidenceUrl ? 'inline' : ''}`
      )
      .join(';');

    const hasInlinePhotosToOffload =
      attendance.some(
        (r) =>
          (r.checkInPhotoUrl.startsWith('data:') &&
            !failedOffloadKeysRef.current.has(`${r.id}:in`)) ||
          (r.checkOutPhotoUrl.startsWith('data:') &&
            !failedOffloadKeysRef.current.has(`${r.id}:out`))
      ) ||
      leaves.some(
        (l) =>
          l.evidenceUrl.startsWith('data:') &&
          !failedOffloadKeysRef.current.has(`lv:${l.id}`)
      );

    const needAttSync =
      Boolean(settings.spreadsheetId) &&
      attendance.length > 0 &&
      attSig !== lastSyncedAttSigRef.current;
    const needLeaveSync =
      Boolean(settings.spreadsheetId) &&
      leaves.length > 0 &&
      leaveSig !== lastSyncedLeaveSigRef.current;

    const hasNewPendingLeaveAlert =
      Boolean(settings.ownerEmail) &&
      leaves.some((lv) => {
        if (lv.status !== 'รออนุมัติ' || notifiedPendingLeaveIdsRef.current.has(lv.id)) {
          return false;
        }
        const tsMatch = lv.id.match(/^lv_(\d+)$/);
        const createdMs = tsMatch ? Number(tsMatch[1]) : 0;
        return createdMs >= sessionStartMsRef.current;
      });

    if (
      !hasInlinePhotosToOffload &&
      !needAttSync &&
      !needLeaveSync &&
      !hasNewPendingLeaveAlert
    ) {
      return;
    }

    const timer = setTimeout(async () => {
      const token = await getAccessToken();
      if (!token) return;

      if (hasInlinePhotosToOffload) {
        await runOffloadInlinePhotosToDrive(token);
      }

      if (settings.spreadsheetId) {
        try {
          if (needAttSync) {
            await writeAttendanceLogToSheet(
              token,
              settings.spreadsheetId,
              attendanceRef.current
            );
            lastSyncedAttSigRef.current = attendanceRef.current
              .map(
                (r) =>
                  `${r.id}|${r.date}|${r.checkInTime}|${r.checkOutTime}|${r.lateStatus}|${r.note}|${r.checkInPhotoUrl.startsWith('http') ? r.checkInPhotoUrl : r.checkInPhotoUrl ? 'inline' : ''}|${r.checkOutPhotoUrl.startsWith('http') ? r.checkOutPhotoUrl : r.checkOutPhotoUrl ? 'inline' : ''}`
              )
              .join(';');
          }
          if (needLeaveSync) {
            await writeLeaveRequestsToSheet(
              token,
              settings.spreadsheetId,
              leavesRef.current
            );
            lastSyncedLeaveSigRef.current = leavesRef.current
              .map(
                (l) =>
                  `${l.id}|${l.status}|${l.reviewerNote}|${l.submittedAt}|${l.evidenceUrl.startsWith('http') ? l.evidenceUrl : l.evidenceUrl ? 'inline' : ''}`
              )
              .join(';');
          }
        } catch {
          // Silent background mirror retry on next change or manual sync
        }
      }

      // Send email alert to owner for brand-new mobile pending leaves created during this active owner session
      if (settings.ownerEmail) {
        for (const lv of leavesRef.current) {
          if (lv.status !== 'รออนุมัติ' || notifiedPendingLeaveIdsRef.current.has(lv.id)) {
            continue;
          }
          const tsMatch = lv.id.match(/^lv_(\d+)$/);
          const createdMs = tsMatch ? Number(tsMatch[1]) : 0;
          if (createdMs < sessionStartMsRef.current) {
            continue;
          }
          notifiedPendingLeaveIdsRef.current.add(lv.id);
          try {
            await sendGmailNotification(token, {
              to: settings.ownerEmail,
              subject: `[สระเพลิน] คำขอ${lv.leaveType}ใหม่จาก ${lv.employeeName}`,
              bodyText: [
                `เรียนเจ้าของร้านสระเพลิน`,
                ``,
                `มีคำขอแจ้งลางานใหม่ส่งเข้ามาจากมือถือพนักงาน:`,
                `- พนักงาน: ${lv.employeeName}`,
                `- ประเภทการลา: ${lv.leaveType} (${lv.durationModeLabel} · ${lv.amountLabel})`,
                `- วันที่: ${lv.dateRangeLabel}`,
                `- ช่วงเวลา: ${lv.timeRangeLabel}`,
                `- เหตุผล: ${lv.reason}`,
                ``,
                `กรุณาเข้าตรวจสอบและอนุมัติในแดชบอร์ดร้านสระเพลิน`,
              ].join('\n'),
            });
            showToast(
              'success',
              `มีคำขอ${lv.leaveType}ใหม่จาก ${lv.employeeName} (ส่งแจ้งเตือนเข้าเมลเจ้าของร้านแล้ว)`
            );
          } catch {
            // Non-fatal if Gmail quota/network fails
          }
        }
      }
    }, 1500);

    return () => clearTimeout(timer);
  }, [
    isGoogleConnected,
    isVerifiedOwnerSession,
    settings.spreadsheetId,
    settings.ownerEmail,
    attendance,
    leaves,
    showToast,
    runOffloadInlinePhotosToDrive,
  ]);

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
        await saveStoreConfigToFirestore(remoteSettings);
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

        const attMap = new Map<string, AttendanceRecord>();
        for (const rec of remoteAttendance) attMap.set(rec.id, rec);
        for (const rec of attendance) attMap.set(rec.id, rec);
        const mergedAttendance = Array.from(attMap.values()).sort((a, b) =>
          `${b.date}${b.checkInTime}`.localeCompare(`${a.date}${a.checkInTime}`)
        );
        if (mergedAttendance.length > 0) {
          updateAttendanceState(mergedAttendance);
          await Promise.all(
            mergedAttendance.map((rec) => ownerSaveAttendanceInFirestore(rec))
          );
          await writeAttendanceLogToSheet(token, spreadsheetId, mergedAttendance);
        }

        const leaveMap = new Map<string, LeaveRequest>();
        for (const lv of remoteLeaves) leaveMap.set(lv.id, lv);
        for (const lv of leaves) leaveMap.set(lv.id, lv);
        const mergedLeaves = Array.from(leaveMap.values()).sort((a, b) =>
          b.submittedAt.localeCompare(a.submittedAt)
        );
        if (mergedLeaves.length > 0) {
          updateLeavesState(mergedLeaves);
          await Promise.all(
            mergedLeaves.map((lv) => ownerSaveLeaveInFirestore(lv))
          );
          await writeLeaveRequestsToSheet(token, spreadsheetId, mergedLeaves);
        }
      } else {
        await saveStoreConfigToFirestore(baseSettings);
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

      let knownSpreadsheetId =
        settings.spreadsheetId || privateStoreRef.current?.spreadsheetId || '';

      if (
        user.email &&
        user.emailVerified &&
        user.email.toLowerCase() ===
          (settings.ownerEmail || 'sa.ploen2026@gmail.com').toLowerCase()
      ) {
        try {
          const seeded = await seedStoreIfMissingInFirestore(
            settings,
            attendance,
            leaves
          );
          if (seeded) {
            showToast(
              'success',
              'ซิงค์ข้อมูลร้านขึ้นฐานข้อมูลกลาง (Real-time) เรียบร้อยแล้ว'
            );
          } else if (!knownSpreadsheetId) {
            const priv = await getPrivateStoreConfigFromFirestore();
            if (priv?.spreadsheetId) {
              knownSpreadsheetId = priv.spreadsheetId;
            }
          }
        } catch {
          // Handled inside seedStoreIfMissingInFirestore
        }
      }

      // Immediately offer to create/connect the 3-tab Google Sheet right after sign-in
      if (!knownSpreadsheetId) {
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
      } else {
        // Sync latest mobile Firestore data into existing Google Sheet right away
        try {
          if (attendance.length > 0) {
            await writeAttendanceLogToSheet(accessToken, knownSpreadsheetId, attendance);
            lastSyncedAttSigRef.current = attendance
              .map((r) => `${r.id}|${r.date}|${r.checkInTime}|${r.checkOutTime}|${r.lateStatus}|${r.note}`)
              .join(';');
          }
          if (leaves.length > 0) {
            await writeLeaveRequestsToSheet(accessToken, knownSpreadsheetId, leaves);
            lastSyncedLeaveSigRef.current = leaves
              .map((l) => `${l.id}|${l.status}|${l.reviewerNote}|${l.submittedAt}`)
              .join(';');
          }
        } catch {
          // Will retry automatically via background effect or manual sync
        }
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
    updateSettingsState(updated);

    if (isVerifiedOwnerSession) {
      try {
        await saveStoreConfigToFirestore(updated);
      } catch (err: any) {
        showToast('error', err?.message || 'ไม่สามารถซิงค์การตั้งค่าขึ้นระบบกลางได้');
      }
    }

    if (!token) {
      showToast(
        'success',
        isVerifiedOwnerSession
          ? 'บันทึกและซิงค์การตั้งค่าขึ้นระบบกลาง Real-time เรียบร้อยแล้ว'
          : 'บันทึกในเครื่องนี้แล้ว (กรุณา Sign in with Google เพื่อซิงค์ให้พนักงานทุกเครื่องเห็น)'
      );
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
          if (isVerifiedOwnerSession) {
            await saveStoreConfigToFirestore(merged);
          }
          await writeSettingsToSheet(token, spreadsheetId, merged);
          showToast('success', 'บันทึกการตั้งค่าลงระบบ Real-time และ Google Sheets เรียบร้อยแล้ว');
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
    const recordId = `att_${Date.now()}`;

    const buildCheckInRecord = (photoUrl: string): AttendanceRecord => ({
      id: recordId,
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
    });

    const saveLocalOnly = (photoUrl: string) => {
      const record = buildCheckInRecord(photoUrl);
      const next = [record, ...attendance.filter((r) => r.id !== record.id)];
      updateAttendanceState(next);
      return { record, next };
    };

    if (!token) {
      const { record } = saveLocalOnly(payload.photoDataUrl);
      try {
        await createAttendanceInFirestore(record);
        showToast(
          'success',
          `ลงเวลาเข้างานของ ${payload.employee.name} และซิงค์ข้อมูลเรียบร้อย (${payload.lateStatus})`
        );
      } catch {
        showToast(
          'error',
          `ลงเวลาในเครื่องแล้ว แต่ซิงค์ขึ้นระบบกลางไม่สำเร็จ`
        );
      }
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
          const { record, next } = saveLocalOnly(uploaded.webViewLink);
          await createAttendanceInFirestore(record);
          await writeAttendanceLogToSheet(token, spreadsheetId, next);
          showToast(
            'success',
            `บันทึกเข้างานและอัปโหลดรูปไปยัง Google Drive สำเร็จ (${payload.lateStatus})`
          );
        } catch (err: any) {
          const { record } = saveLocalOnly(payload.photoDataUrl);
          try {
            await createAttendanceInFirestore(record);
          } catch {
            // Ignored if offline
          }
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

    const syncCheckoutCloud = async (photoUrl: string) => {
      await employeeCheckoutInFirestore({
        recordId: payload.existingRecord.id,
        checkOutTime: payload.time,
        checkOutCoords: payload.coords,
        checkOutDistance: payload.distance,
        totalHours: payload.totalHours,
        checkOutPhotoUrl: photoUrl,
      });
    };

    if (!token) {
      saveLocalCheckout(payload.photoDataUrl);
      try {
        await syncCheckoutCloud(payload.photoDataUrl);
        showToast(
          'success',
          `ลงเวลาออกงานสำเร็จและซิงค์ข้อมูลเรียบร้อย · ชั่วโมงทำงานรวม ${payload.totalHours.toFixed(2)} ชม.`
        );
      } catch {
        showToast('error', 'บันทึกออกงานในเครื่องแล้ว แต่ซิงค์ขึ้นระบบกลางไม่สำเร็จ');
      }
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
          await syncCheckoutCloud(uploaded.webViewLink);
          await writeAttendanceLogToSheet(token, spreadsheetId, next);
          showToast(
            'success',
            `ลงเวลาออกงานและอัปเดต Google Sheets สำเร็จ (${payload.totalHours.toFixed(2)} ชม.)`
          );
        } catch (err: any) {
          saveLocalCheckout(payload.photoDataUrl);
          try {
            await syncCheckoutCloud(payload.photoDataUrl);
          } catch {
            // Ignored
          }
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
    const leaveId = `lv_${Date.now()}`;

    const buildLeaveItem = (evidenceUrl: string): LeaveRequest => ({
      id: leaveId,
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
    });

    const saveLocalLeave = (evidenceUrl: string) => {
      const item = buildLeaveItem(evidenceUrl);
      const next = [item, ...leaves.filter((l) => l.id !== item.id)];
      updateLeavesState(next);
      return { item, next };
    };

    if (!token) {
      const { item } = saveLocalLeave(payload.evidenceDataUrl);
      try {
        await createLeaveInFirestore(item);
        showToast('success', 'ส่งคำขอแจ้งลางานและซิงค์ขึ้นระบบกลางเรียบร้อยแล้ว (สถานะ: รออนุมัติ)');
      } catch {
        showToast('error', 'บันทึกคำขอในเครื่องแล้ว แต่ซิงค์ขึ้นระบบกลางไม่สำเร็จ');
      }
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
          const { item, next } = saveLocalLeave(finalEvidenceUrl);
          notifiedPendingLeaveIdsRef.current.add(item.id);
          await createLeaveInFirestore(item);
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
          const { item } = saveLocalLeave(payload.evidenceDataUrl);
          try {
            await createLeaveInFirestore(item);
          } catch {
            // Ignored
          }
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
    reviewerNote: string,
    employeeEmailOverride?: string
  ) => {
    const token = await getAccessToken();
    const targetEmp = settings.employees.find((e) => e.id === leave.employeeId);
    const trimmedOverride = (employeeEmailOverride || '').trim();
    const recipientEmail = trimmedOverride || targetEmp?.email || '';

    const persistUpdatedEmployeeEmail = async () => {
      if (trimmedOverride && targetEmp && trimmedOverride !== targetEmp.email) {
        const nextSettings: StoreSettings = {
          ...settings,
          employees: settings.employees.map((e) =>
            e.id === targetEmp.id ? { ...e, email: trimmedOverride } : e
          ),
        };
        updateSettingsState(nextSettings);
        try {
          await saveStoreConfigToFirestore(nextSettings);
        } catch {
          // Non-fatal if offline
        }
      }
    };

    const applyLocal = () => {
      const next = leaves.map((l) =>
        l.id === leave.id ? { ...l, status: decision, reviewerNote } : l
      );
      updateLeavesState(next);
      return next;
    };

    const sendDecisionEmail = async (activeToken: string) => {
      if (!recipientEmail) return false;
      await sendGmailNotification(activeToken, {
        to: recipientEmail,
        subject: `[สระเพลิน] แจ้งผลการพิจารณาคำขอ${leave.leaveType}: ${decision}`,
        bodyText: [
          `สวัสดีคุณ ${leave.employeeName}`,
          ``,
          `เจ้าของร้านสระเพลินได้พิจารณาคำขอลาของคุณเรียบร้อยแล้ว โดยมีรายละเอียดดังนี้:`,
          `- ประเภทการลา: ${leave.leaveType} (${leave.durationModeLabel})`,
          `- วันที่ลา: ${leave.dateRangeLabel}`,
          `- ช่วงเวลา: ${leave.timeRangeLabel} (${leave.amountLabel})`,
          `- ผลการพิจารณา: ${decision}`,
          reviewerNote ? `- หมายเหตุจากเจ้าของร้าน: ${reviewerNote}` : '',
          ``,
          `ขอบคุณครับ / ร้านสระเพลิน (Sa-Ploen)`,
        ]
          .filter(Boolean)
          .join('\n'),
      });
      return true;
    };

    const details = [
      `พนักงาน: ${leave.employeeName}`,
      `รายการ: ${leave.leaveType} (${leave.dateRangeLabel} · ${leave.amountLabel})`,
      `ผลการพิจารณา: ${decision}`,
      recipientEmail
        ? `ส่งอีเมลแจ้งผลไปยัง ${recipientEmail} ผ่าน Gmail`
        : 'คำเตือน: พนักงานคนนี้ยังไม่มีอีเมล (ระบบจะอัปเดตสถานะโดยไม่ส่งเมล)',
    ];

    if (!token) {
      setConfirmation({
        title: `ยืนยัน${decision === 'อนุมัติแล้ว' ? 'อนุมัติ' : 'ไม่อนุมัติ'}และส่งอีเมลแจ้งพนักงาน`,
        description:
          'กรุณาเชื่อมต่อบัญชี Google ของเจ้าของร้านเพื่ออัปเดตสถานะใน Google Sheets, ซิงค์ระบบ Real-time และส่งอีเมลแจ้งผลไปยังพนักงาน',
        details,
        isDestructive: decision === 'ไม่อนุมัติ',
        confirmLabel: 'เชื่อมต่อ Google และยืนยัน',
        onConfirm: async () => {
          try {
            const { user, accessToken } = await googleSignIn();
            setGoogleUser(user);
            setIsGoogleConnected(true);
            if (
              user.email &&
              settings.ownerEmail &&
              user.email.toLowerCase() !== settings.ownerEmail.toLowerCase()
            ) {
              showToast('error', `บัญชี ${user.email} ไม่ใช่บัญชีเจ้าของร้าน (${settings.ownerEmail})`);
              return;
            }
            const next = applyLocal();
            await persistUpdatedEmployeeEmail();
            await reviewLeaveInFirestore(leave.id, decision, reviewerNote);
            const { spreadsheetId } = await ensureSheetReady(accessToken);
            await writeLeaveRequestsToSheet(accessToken, spreadsheetId, next);
            const emailSent = await sendDecisionEmail(accessToken);
            showToast(
              'success',
              emailSent
                ? `อัปเดตสถานะ "${decision}" และส่งอีเมลแจ้ง ${recipientEmail} เรียบร้อยแล้ว`
                : `อัปเดตสถานะ "${decision}" แล้ว (ยังไม่ได้ส่งเมลเนื่องจากไม่มีอีเมลพนักงาน)`
            );
          } catch (err: any) {
            showToast('error', err?.message || 'ไม่สามารถเชื่อมต่อ Google เพื่อส่งเมลได้');
          }
        },
      });
      return;
    }

    setConfirmation({
      title: `ยืนยัน${decision === 'อนุมัติแล้ว' ? 'อนุมัติ' : 'ไม่อนุมัติ'}คำขอลา`,
      description:
        'ระบบจะอัปเดตสถานะคำขอลาในระบบ Real-time และแท็บ Leave_Requests ของ Google Sheets' +
        (recipientEmail ? ' พร้อมส่งอีเมลแจ้งผลให้พนักงานผ่าน Gmail' : ''),
      details,
      isDestructive: decision === 'ไม่อนุมัติ',
      confirmLabel: decision === 'อนุมัติแล้ว' ? 'ยืนยันอนุมัติ' : 'ยืนยันไม่อนุมัติ',
      onConfirm: async () => {
        const next = applyLocal();
        try {
          await persistUpdatedEmployeeEmail();
          if (isVerifiedOwnerSession) {
            await reviewLeaveInFirestore(leave.id, decision, reviewerNote);
          }
          const { spreadsheetId } = await ensureSheetReady(token);
          await writeLeaveRequestsToSheet(token, spreadsheetId, next);
          const emailSent = await sendDecisionEmail(token);
          showToast(
            'success',
            emailSent
              ? `อัปเดตสถานะ "${decision}" ลง Google Sheets และส่งอีเมลแจ้ง ${recipientEmail} เรียบร้อยแล้ว`
              : `อัปเดตสถานะ "${decision}" ลง Google Sheets แล้ว (พนักงานยังไม่มีอีเมล)`
          );
        } catch (err: any) {
          showToast('error', err?.message || 'อัปเดตในเครื่องแล้ว แต่ไม่สามารถซิงค์ Sheets/Gmail ได้');
        }
      },
    });
  };

  const handleMarkAbsent = async (employee: Employee, date: string, note: string) => {
    const token = await getAccessToken();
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

    const applyLocal = () => {
      const next = [record, ...attendance];
      updateAttendanceState(next);
      return next;
    };

    const syncAbsentCloud = async () => {
      if (isVerifiedOwnerSession) {
        await ownerSaveAttendanceInFirestore(record);
      }
    };

    if (!token) {
      applyLocal();
      try {
        await syncAbsentCloud();
        showToast(
          'success',
          isVerifiedOwnerSession
            ? `บันทึกขาดงานของ ${employee.name} วันที่ ${date} และซิงค์แล้ว`
            : `บันทึกขาดงานในเครื่องแล้ว (Sign in with Google เพื่อซิงค์)`
        );
      } catch {
        showToast('error', 'บันทึกในเครื่องแล้ว แต่ซิงค์ขึ้นระบบกลางไม่สำเร็จ');
      }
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
          await syncAbsentCloud();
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

    const existingTarget = payload.editingRecordId
      ? attendance.find((rec) => rec.id === payload.editingRecordId)
      : undefined;
    const savedRecord = buildRecord(existingTarget);

    const applyLocal = () => {
      let next: AttendanceRecord[];
      if (payload.editingRecordId) {
        next = attendance.map((rec) =>
          rec.id === payload.editingRecordId ? savedRecord : rec
        );
      } else {
        next = [savedRecord, ...attendance];
      }
      updateAttendanceState(next);
      return next;
    };

    const syncManualCloud = async () => {
      if (isVerifiedOwnerSession) {
        await ownerSaveAttendanceInFirestore(savedRecord);
      }
    };

    if (!token) {
      applyLocal();
      try {
        await syncManualCloud();
        showToast(
          'success',
          isVerifiedOwnerSession
            ? isEdit
              ? `แก้ไขเวลาทำงานของ ${payload.employee.name} และซิงค์ระบบกลางแล้ว`
              : `เพิ่มเวลาทำงานให้ ${payload.employee.name} และซิงค์ระบบกลางแล้ว`
            : `บันทึกในเครื่องแล้ว (Sign in with Google เพื่อซิงค์ให้พนักงานทุกเครื่องเห็น)`
        );
      } catch {
        showToast('error', 'บันทึกในเครื่องแล้ว แต่ซิงค์ขึ้นระบบกลางไม่สำเร็จ');
      }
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
          await syncManualCloud();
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

    const syncDeleteCloud = async () => {
      if (isVerifiedOwnerSession) {
        await deleteAttendanceInFirestore(record.id);
      }
    };

    if (!token) {
      applyLocal();
      try {
        await syncDeleteCloud();
        showToast('success', `ลบบันทึกเวลาของ ${record.employeeName} วันที่ ${record.date} แล้ว`);
      } catch {
        showToast('error', 'ลบในเครื่องแล้ว แต่ซิงค์ขึ้นระบบกลางไม่สำเร็จ');
      }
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
          await syncDeleteCloud();
          const { spreadsheetId } = await ensureSheetReady(token);
          await writeAttendanceLogToSheet(token, spreadsheetId, next);
          showToast('success', 'ลบบันทึกเวลาและอัปเดต Google Sheets เรียบร้อยแล้ว');
        } catch (err: any) {
          showToast('error', err?.message || 'ลบในเครื่องแล้ว แต่ไม่สามารถอัปเดต Sheets ได้');
        }
      },
    });
  };

  const handleSaveManualLeave = async (payload: {
    editingLeaveId?: string;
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
    status: LeaveStatus;
    reviewerNote: string;
    notifyEmployeeEmail?: boolean;
  }) => {
    const token = await getAccessToken();
    const isEdit = Boolean(payload.editingLeaveId);
    const existingTarget = payload.editingLeaveId
      ? leaves.find((lv) => lv.id === payload.editingLeaveId)
      : undefined;

    const savedLeave: LeaveRequest = {
      id: existingTarget?.id || `lv_${Date.now()}`,
      submittedAt:
        existingTarget?.submittedAt || `${getLocalDateKey()} ${getLocalTimeHHMM()}`,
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
      evidenceUrl: existingTarget?.evidenceUrl || '',
      status: payload.status,
      reviewerNote: payload.reviewerNote,
    };

    const applyLocal = () => {
      let next: LeaveRequest[];
      if (payload.editingLeaveId) {
        next = leaves.map((lv) =>
          lv.id === payload.editingLeaveId ? savedLeave : lv
        );
      } else {
        next = [savedLeave, ...leaves];
      }
      updateLeavesState(next);
      return next;
    };

    const syncLeaveCloud = async () => {
      if (isVerifiedOwnerSession) {
        await ownerSaveLeaveInFirestore(savedLeave);
      }
    };

    if (!token) {
      applyLocal();
      try {
        await syncLeaveCloud();
        showToast(
          'success',
          isVerifiedOwnerSession
            ? isEdit
              ? `แก้ไขข้อมูลการลาของ ${payload.employee.name} และซิงค์ระบบกลางแล้ว`
              : `เพิ่มข้อมูลการลาให้ ${payload.employee.name} และซิงค์ระบบกลางแล้ว`
            : 'บันทึกข้อมูลการลาในเครื่องแล้ว (Sign in with Google เพื่อซิงค์ให้พนักงานเห็น)'
        );
      } catch {
        showToast('error', 'บันทึกในเครื่องแล้ว แต่ซิงค์ขึ้นระบบกลางไม่สำเร็จ');
      }
      return;
    }

    const details = [
      `พนักงาน: ${payload.employee.name}`,
      `ประเภท/รูปแบบ: ${payload.leaveType} · ${payload.durationModeLabel} (${payload.amountLabel})`,
      `วันที่ลา: ${payload.dateRangeLabel} (${payload.timeRangeLabel})`,
      `สถานะ: ${payload.status}`,
      payload.reviewerNote ? `หมายเหตุ: ${payload.reviewerNote}` : '',
      payload.notifyEmployeeEmail && payload.employee.email
        ? `ส่งอีเมลแจ้งผลไปยัง ${payload.employee.email}`
        : '',
    ].filter(Boolean);

    setConfirmation({
      title: isEdit
        ? 'ยืนยันแก้ไขข้อมูลการลาลง Google Sheets'
        : 'ยืนยันเพิ่มข้อมูลการลาลง Google Sheets',
      description:
        'ระบบจะอัปเดตข้อมูลในระบบ Real-time และแท็บ Leave_Requests ของ Google Sheets',
      details,
      confirmLabel: 'ยืนยันบันทึกข้อมูลการลา',
      onConfirm: async () => {
        const next = applyLocal();
        try {
          await syncLeaveCloud();
          const { spreadsheetId } = await ensureSheetReady(token);
          await writeLeaveRequestsToSheet(token, spreadsheetId, next);
          if (payload.notifyEmployeeEmail && payload.employee.email) {
            await sendGmailNotification(token, {
              to: payload.employee.email,
              subject: `[สระเพลิน] อัปเดตข้อมูล${payload.leaveType}: ${payload.status}`,
              bodyText: [
                `สวัสดีคุณ ${payload.employee.name}`,
                ``,
                `เจ้าของร้านได้อัปเดตข้อมูลคำขอลาของคุณ โดยมีรายละเอียดดังนี้:`,
                `- ประเภท: ${payload.leaveType} (${payload.durationModeLabel})`,
                `- วันที่ลา: ${payload.dateRangeLabel}`,
                `- ช่วงเวลา: ${payload.timeRangeLabel} (${payload.amountLabel})`,
                `- สถานะ: ${payload.status}`,
                payload.reviewerNote ? `- หมายเหตุ: ${payload.reviewerNote}` : '',
              ]
                .filter(Boolean)
                .join('\n'),
            });
          }
          showToast(
            'success',
            isEdit
              ? 'แก้ไขข้อมูลการลาและอัปเดต Google Sheets เรียบร้อยแล้ว'
              : 'เพิ่มข้อมูลการลาและอัปเดต Google Sheets เรียบร้อยแล้ว'
          );
        } catch (err: any) {
          showToast('error', err?.message || 'บันทึกในเครื่องแล้ว แต่ไม่สามารถอัปเดต Sheets ได้');
        }
      },
    });
  };

  const handleDeleteLeave = async (leave: LeaveRequest) => {
    const token = await getAccessToken();

    const applyLocal = () => {
      const next = leaves.filter((lv) => lv.id !== leave.id);
      updateLeavesState(next);
      return next;
    };

    const syncDeleteCloud = async () => {
      if (isVerifiedOwnerSession) {
        await deleteLeaveInFirestore(leave.id);
      }
    };

    if (!token) {
      applyLocal();
      try {
        await syncDeleteCloud();
        showToast('success', `ลบข้อมูลการลาของ ${leave.employeeName} แล้ว`);
      } catch {
        showToast('error', 'ลบในเครื่องแล้ว แต่ซิงค์ขึ้นระบบกลางไม่สำเร็จ');
      }
      return;
    }

    setConfirmation({
      title: 'ยืนยันลบข้อมูลการลา',
      description:
        'ระบบจะลบรายการลานี้ออกจากระบบ Real-time และอัปเดตแท็บ Leave_Requests ใน Google Sheets',
      details: [
        `พนักงาน: ${leave.employeeName}`,
        `รายการ: ${leave.leaveType} (${leave.dateRangeLabel} · ${leave.amountLabel})`,
        `สถานะเดิม: ${leave.status}`,
      ],
      isDestructive: true,
      confirmLabel: 'ยืนยันลบข้อมูลการลา',
      onConfirm: async () => {
        const next = applyLocal();
        try {
          await syncDeleteCloud();
          const { spreadsheetId } = await ensureSheetReady(token);
          await writeLeaveRequestsToSheet(token, spreadsheetId, next);
          showToast('success', 'ลบข้อมูลการลาและอัปเดต Google Sheets เรียบร้อยแล้ว');
        } catch (err: any) {
          showToast('error', err?.message || 'ลบในเครื่องแล้ว แต่ไม่สามารถอัปเดต Sheets ได้');
        }
      },
    });
  };

  const handleOffloadPhotosToDrive = async () => {
    const token = await getAccessToken();
    if (!token) {
      showToast('error', 'กรุณากด Sign in with Google ก่อนย้ายรูปเข้า Google Drive');
      return;
    }
    failedOffloadKeysRef.current.clear();
    await runOffloadInlinePhotosToDrive(token, { showNoopToast: true });
  };

  const handleCleanupOldData = async (payload: {
    mode: 'clear_photos' | 'delete_records';
    scopeLabel: string;
    targetAttendanceIds: string[];
    targetLeaveIds: string[];
  }) => {
    const attIdSet = new Set(payload.targetAttendanceIds);
    const leaveIdSet = new Set(payload.targetLeaveIds);

    const targetAttCount = attendanceRef.current.filter((r) => attIdSet.has(r.id)).length;
    const targetLeaveCount = leavesRef.current.filter((l) => leaveIdSet.has(l.id)).length;

    if (targetAttCount === 0 && targetLeaveCount === 0) {
      showToast('error', 'ไม่พบรายการหรือรูปภาพในช่วงเวลาที่เลือก');
      return;
    }

    const isPhotoOnly = payload.mode === 'clear_photos';

    setConfirmation({
      title: isPhotoOnly
        ? `ยืนยันล้างเฉพาะรูปเก่า (${payload.scopeLabel})`
        : `ยืนยันลบรายการเก่าทั้งหมด (${payload.scopeLabel})`,
      description: isPhotoOnly
        ? 'ระบบจะลบรูปถ่าย/รูปหลักฐานออกจากประวัติในช่วงเวลาที่เลือก เพื่อประหยัดพื้นที่ฐานข้อมูล โดยเวลาเข้า-ออกงานและข้อมูลการลายังคงอยู่ครบถ้วน'
        : 'ระบบจะลบประวัติลงเวลาและใบลาในช่วงเวลาที่เลือกออกจากระบบกลางถาวร กรุณาตรวจสอบว่าได้ซิงค์เข้า Google Sheets หรือดาวน์โหลด Excel สำรองไว้เรียบร้อยแล้ว',
      details: [
        `ช่วงเวลา: ${payload.scopeLabel}`,
        `ประวัติลงเวลาที่เกี่ยวข้อง: ${targetAttCount} รายการ`,
        `ประวัติการลาที่เกี่ยวข้อง: ${targetLeaveCount} รายการ`,
        isPhotoOnly
          ? 'บันทึกเวลาเข้า-ออกงาน ชั่วโมงทำงาน และสถานะการลาจะไม่ถูกลบ'
          : 'หากเชื่อมต่อ Google Sheets ไว้ ระบบจะอัปเดตแท็บ Sheets ให้ตรงกัน',
      ],
      isDestructive: true,
      confirmLabel: isPhotoOnly ? 'ยืนยันล้างรูปเก่า' : 'ยืนยันลบรายการเก่า',
      onConfirm: async () => {
        setIsSyncing(true);
        try {
          let nextAttendance = attendanceRef.current;
          let nextLeaves = leavesRef.current;

          if (isPhotoOnly) {
            const updatedAttList: AttendanceRecord[] = [];
            nextAttendance = attendanceRef.current.map((rec) => {
              if (!attIdSet.has(rec.id)) return rec;
              if (!rec.checkInPhotoUrl && !rec.checkOutPhotoUrl) return rec;
              const updated = {
                ...rec,
                checkInPhotoUrl: '',
                checkOutPhotoUrl: '',
              };
              updatedAttList.push(updated);
              return updated;
            });

            const updatedLeaveList: LeaveRequest[] = [];
            nextLeaves = leavesRef.current.map((lv) => {
              if (!leaveIdSet.has(lv.id)) return lv;
              if (!lv.evidenceUrl) return lv;
              const updated = {
                ...lv,
                evidenceUrl: '',
              };
              updatedLeaveList.push(updated);
              return updated;
            });

            updateAttendanceState(nextAttendance);
            updateLeavesState(nextLeaves);

            if (isVerifiedOwnerSession) {
              await Promise.all([
                ...updatedAttList.map((r) => ownerSaveAttendanceInFirestore(r)),
                ...updatedLeaveList.map((l) => ownerSaveLeaveInFirestore(l)),
              ]);
            }
          } else {
            nextAttendance = attendanceRef.current.filter((r) => !attIdSet.has(r.id));
            nextLeaves = leavesRef.current.filter((l) => !leaveIdSet.has(l.id));

            updateAttendanceState(nextAttendance);
            updateLeavesState(nextLeaves);

            if (isVerifiedOwnerSession) {
              await Promise.all([
                ...payload.targetAttendanceIds.map((id) => deleteAttendanceInFirestore(id)),
                ...payload.targetLeaveIds.map((id) => deleteLeaveInFirestore(id)),
              ]);
            }
          }

          const token = await getAccessToken();
          if (token && settings.spreadsheetId) {
            await writeAttendanceLogToSheet(token, settings.spreadsheetId, nextAttendance);
            await writeLeaveRequestsToSheet(token, settings.spreadsheetId, nextLeaves);
          }

          showToast(
            'success',
            isPhotoOnly
              ? `ล้างรูปเก่าในช่วง ${payload.scopeLabel} เรียบร้อยแล้ว`
              : `ลบรายการเก่าในช่วง ${payload.scopeLabel} เรียบร้อยแล้ว`
          );
        } catch (err: any) {
          showToast('error', err?.message || 'เกิดข้อผิดพลาดในการล้างข้อมูลเก่า');
        } finally {
          setIsSyncing(false);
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
            isOffloadingPhotos={isOffloadingPhotos}
            onUnlockAdmin={() => setIsAdminUnlocked(true)}
            onLockAdmin={() => setIsAdminUnlocked(false)}
            onGoogleSignIn={handleGoogleSignIn}
            onSetupOrSyncSheet={handleSetupOrSyncSheet}
            onOffloadPhotosToDrive={handleOffloadPhotosToDrive}
            onCleanupOldData={handleCleanupOldData}
            onReviewLeave={handleReviewLeave}
            onMarkAbsent={handleMarkAbsent}
            onSaveManualAttendance={handleSaveManualAttendance}
            onDeleteAttendance={handleDeleteAttendance}
            onSaveManualLeave={handleSaveManualLeave}
            onDeleteLeave={handleDeleteLeave}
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
                expectedPinHash={settings.adminPinHash}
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
