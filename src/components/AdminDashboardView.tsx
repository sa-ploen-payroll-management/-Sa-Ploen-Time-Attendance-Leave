import React, { useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  CalendarDays,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  HardDrive,
  ImageOff,
  Lock,
  Mail,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  UploadCloud,
  UserX,
  X,
} from 'lucide-react';
import {
  AttendanceRecord,
  Employee,
  HalfDayPeriod,
  LeaveDurationMode,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  StoreSettings,
} from '../types/app';
import {
  calculateLateStatus,
  calculateLeaveMetrics,
  calculateWorkingHours,
  exportAttendanceCsv,
  exportAttendanceExcel,
  exportLeaveCsv,
  formatHoursLabel,
  formatThaiDateFromKey,
  getLocalDateKey,
  getLocalMonthKey,
  getMonthsAgoDateKey,
  getMonthsAgoMonthKey,
} from '../utils/geoAndTime';
import { AdminPinGate } from './AdminPinGate';

interface AdminDashboardViewProps {
  settings: StoreSettings;
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  isAdminUnlocked: boolean;
  googleUser: User | null;
  isGoogleConnected: boolean;
  isOffloadingPhotos: boolean;
  onUnlockAdmin: () => void;
  onLockAdmin: () => void;
  onGoogleSignIn: () => Promise<void>;
  onSetupOrSyncSheet: (direction: 'auto' | 'pull' | 'push') => Promise<void>;
  onOffloadPhotosToDrive: () => Promise<void>;
  onCleanupOldData: (payload: {
    mode: 'clear_photos' | 'delete_records';
    scopeLabel: string;
    targetAttendanceIds: string[];
    targetLeaveIds: string[];
  }) => Promise<void>;
  onReviewLeave: (
    leave: LeaveRequest,
    decision: 'อนุมัติแล้ว' | 'ไม่อนุมัติ',
    reviewerNote: string,
    employeeEmailOverride?: string
  ) => Promise<void>;
  onMarkAbsent: (employee: Employee, date: string, note: string) => Promise<void>;
  onSaveManualAttendance: (payload: {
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
  }) => Promise<void>;
  onDeleteAttendance: (record: AttendanceRecord) => Promise<void>;
  onSaveManualLeave: (payload: {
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
  }) => Promise<void>;
  onDeleteLeave: (leave: LeaveRequest) => Promise<void>;
  onViewPhoto: (url: string, title: string) => void;
}

function toTimeInputHHMM(raw: string): string {
  const match = (raw || '').match(/^(\d{2}:\d{2})/);
  return match ? match[1] : '';
}

function toFullTimeString(hhmm: string, original?: string): string {
  if (!hhmm) return '';
  if (original && original.startsWith(hhmm) && /^\d{2}:\d{2}:\d{2}$/.test(original)) {
    return original;
  }
  return `${hhmm}:00`;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  settings,
  attendance,
  leaves,
  isAdminUnlocked,
  googleUser,
  isGoogleConnected,
  isOffloadingPhotos,
  onUnlockAdmin,
  onLockAdmin,
  onGoogleSignIn,
  onSetupOrSyncSheet,
  onOffloadPhotosToDrive,
  onCleanupOldData,
  onReviewLeave,
  onMarkAbsent,
  onSaveManualAttendance,
  onDeleteAttendance,
  onSaveManualLeave,
  onDeleteLeave,
  onViewPhoto,
}) => {
  const [periodMode, setPeriodMode] = useState<'daily' | 'monthly'>('daily');
  const [selectedDate, setSelectedDate] = useState(() => getLocalDateKey());
  const [selectedMonth, setSelectedMonth] = useState(() => getLocalMonthKey());
  const [employeeFilter, setEmployeeFilter] = useState('all');

  const [showAbsentModal, setShowAbsentModal] = useState(false);
  const [absentEmpId, setAbsentEmpId] = useState('');
  const [absentDate, setAbsentDate] = useState(() => getLocalDateKey());
  const [absentNote, setAbsentNote] = useState('ไม่มาทำงานโดยไม่แจ้งล่วงหน้า');

  // Add / Edit Attendance Modal state
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<AttendanceRecord | null>(null);
  const [manualEmpId, setManualEmpId] = useState('');
  const [manualDate, setManualDate] = useState(() => getLocalDateKey());
  const [manualType, setManualType] = useState<'work' | 'absent'>('work');
  const [manualCheckIn, setManualCheckIn] = useState('10:00');
  const [manualCheckOut, setManualCheckOut] = useState('20:00');
  const [manualNote, setManualNote] = useState('');
  const [manualError, setManualError] = useState('');

  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewEmails, setReviewEmails] = useState<Record<string, string>>({});
  const [copiedLink, setCopiedLink] = useState(false);

  // Leave History & Add / Edit Leave Modal state
  const [leaveStatusFilter, setLeaveStatusFilter] = useState<'all' | LeaveStatus>('all');
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [editingLeave, setEditingLeave] = useState<LeaveRequest | null>(null);
  const [leaveEmpId, setLeaveEmpId] = useState('');
  const [leaveTypeInput, setLeaveTypeInput] = useState<LeaveType>('ลากิจ');
  const [leaveModeInput, setLeaveModeInput] = useState<LeaveDurationMode>('full_day');
  const [leaveStartDate, setLeaveStartDate] = useState(() => getLocalDateKey());
  const [leaveEndDate, setLeaveEndDate] = useState(() => getLocalDateKey());
  const [leaveHalfPeriod, setLeaveHalfPeriod] = useState<HalfDayPeriod>('morning');
  const [leaveHourlyStart, setLeaveHourlyStart] = useState('13:00');
  const [leaveHourlyEnd, setLeaveHourlyEnd] = useState('15:30');
  const [leaveStatusInput, setLeaveStatusInput] = useState<LeaveStatus>('อนุมัติแล้ว');
  const [leaveReasonInput, setLeaveReasonInput] = useState('');
  const [leaveReviewerNoteInput, setLeaveReviewerNoteInput] = useState('');
  const [leaveNotifyEmail, setLeaveNotifyEmail] = useState(false);
  const [leaveModalError, setLeaveModalError] = useState('');

  // Storage & Old Data Cleanup state
  const [cleanupScope, setCleanupScope] = useState<'month' | 'older_3m' | 'older_6m'>('month');
  const [cleanupMonth, setCleanupMonth] = useState(() => getMonthsAgoMonthKey(3));

  const filteredAttendance = useMemo(() => {
    return attendance
      .filter((r) => {
        const matchPeriod =
          periodMode === 'daily'
            ? r.date === selectedDate
            : r.date.startsWith(selectedMonth);
        const matchEmp =
          employeeFilter === 'all' ? true : r.employeeId === employeeFilter;
        return matchPeriod && matchEmp;
      })
      .sort((a, b) => `${b.date}${b.checkInTime}`.localeCompare(`${a.date}${a.checkInTime}`));
  }, [attendance, periodMode, selectedDate, selectedMonth, employeeFilter]);

  const filteredLeaves = useMemo(() => {
    return leaves
      .filter((l) => {
        const dateStr = l.startDate || l.submittedAt.slice(0, 10);
        const matchPeriod =
          periodMode === 'daily'
            ? dateStr === selectedDate || l.submittedAt.startsWith(selectedDate)
            : dateStr.startsWith(selectedMonth) || l.submittedAt.startsWith(selectedMonth);
        const matchEmp =
          employeeFilter === 'all' ? true : l.employeeId === employeeFilter;
        return matchPeriod && matchEmp;
      })
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }, [leaves, periodMode, selectedDate, selectedMonth, employeeFilter]);

  const displayedLeaves = useMemo(() => {
    if (leaveStatusFilter === 'all') return filteredLeaves;
    return filteredLeaves.filter((l) => l.status === leaveStatusFilter);
  }, [filteredLeaves, leaveStatusFilter]);

  const pendingLeaves = useMemo(
    () =>
      leaves
        .filter((l) => l.status === 'รออนุมัติ')
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
    [leaves]
  );

  const storageSummary = useMemo(() => {
    let inlineCount = 0;
    let inlineChars = 0;
    let driveLinkCount = 0;

    const inspectUrl = (url: string) => {
      if (!url) return;
      if (url.startsWith('data:')) {
        inlineCount += 1;
        inlineChars += url.length;
      } else if (url.startsWith('http')) {
        driveLinkCount += 1;
      }
    };

    for (const r of attendance) {
      inspectUrl(r.checkInPhotoUrl);
      inspectUrl(r.checkOutPhotoUrl);
    }
    for (const l of leaves) {
      inspectUrl(l.evidenceUrl);
    }

    const approxKb = Math.round((inlineChars * 0.75) / 1024);
    const sizeLabel =
      approxKb >= 1024 ? `${(approxKb / 1024).toFixed(2)} MB` : `${approxKb} KB`;

    return { inlineCount, driveLinkCount, sizeLabel };
  }, [attendance, leaves]);

  const cleanupPreview = useMemo(() => {
    const cutoff3m = getMonthsAgoDateKey(3);
    const cutoff6m = getMonthsAgoDateKey(6);

    const matchDate = (dateStr: string) => {
      if (!dateStr) return false;
      if (cleanupScope === 'month') return dateStr.startsWith(cleanupMonth);
      if (cleanupScope === 'older_3m') return dateStr < cutoff3m;
      return dateStr < cutoff6m;
    };

    const matchedAttendance = attendance.filter((r) => matchDate(r.date));
    const matchedLeaves = leaves.filter((l) =>
      matchDate(l.startDate || l.submittedAt.slice(0, 10))
    );

    const attendanceWithPhotos = matchedAttendance.filter(
      (r) => Boolean(r.checkInPhotoUrl || r.checkOutPhotoUrl)
    );
    const leavesWithPhotos = matchedLeaves.filter((l) => Boolean(l.evidenceUrl));

    let photoCount = 0;
    for (const r of attendanceWithPhotos) {
      if (r.checkInPhotoUrl) photoCount += 1;
      if (r.checkOutPhotoUrl) photoCount += 1;
    }
    photoCount += leavesWithPhotos.length;

    const scopeLabel =
      cleanupScope === 'month'
        ? `เดือน ${cleanupMonth}`
        : cleanupScope === 'older_3m'
          ? `เก่ากว่า 3 เดือน (ก่อน ${cutoff3m})`
          : `เก่ากว่า 6 เดือน (ก่อน ${cutoff6m})`;

    return {
      scopeLabel,
      matchedAttendanceIds: matchedAttendance.map((r) => r.id),
      matchedLeaveIds: matchedLeaves.map((l) => l.id),
      photoAttendanceIds: attendanceWithPhotos.map((r) => r.id),
      photoLeaveIds: leavesWithPhotos.map((l) => l.id),
      photoCount,
      totalRecordsCount: matchedAttendance.length + matchedLeaves.length,
    };
  }, [attendance, leaves, cleanupScope, cleanupMonth]);

  const stats = useMemo(() => {
    let normalCount = 0;
    let lateCount = 0;
    let totalLateMinutes = 0;
    let absentCount = 0;
    let totalWorkHours = 0;

    for (const r of filteredAttendance) {
      if (r.recordType === 'absent') {
        absentCount += 1;
      } else {
        if (r.lateMinutes > 0) {
          lateCount += 1;
          totalLateMinutes += r.lateMinutes;
        } else {
          normalCount += 1;
        }
        if (r.totalHours !== null) {
          totalWorkHours += r.totalHours;
        }
      }
    }

    const leaveByType = {
      ลากิจ: { days: 0, hours: 0 },
      ลาป่วย: { days: 0, hours: 0 },
      ลาพักร้อน: { days: 0, hours: 0 },
    };

    for (const l of filteredLeaves) {
      if (l.status === 'อนุมัติแล้ว') {
        leaveByType[l.leaveType].days += l.amountDays;
        leaveByType[l.leaveType].hours += l.amountHours;
      }
    }

    return {
      normalCount,
      lateCount,
      totalLateMinutes,
      absentCount,
      totalWorkHours: Math.round(totalWorkHours * 100) / 100,
      leaveByType,
    };
  }, [filteredAttendance, filteredLeaves]);

  // Owner-only restriction: if signed in with Google, email must match ownerEmail
  const isOwnerEmailMismatch =
    Boolean(googleUser?.email) &&
    Boolean(settings.ownerEmail) &&
    googleUser!.email!.toLowerCase() !== settings.ownerEmail.toLowerCase();

  if (isOwnerEmailMismatch) {
    return (
      <div className="max-w-md mx-auto bg-white border border-[#FECACA] rounded-2xl p-6 sm:p-8 space-y-4 text-center">
        <div className="w-12 h-12 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-semibold text-[#2C221A]">
          สงวนสิทธิ์เฉพาะเจ้าของร้านเท่านั้น
        </h2>
        <p className="text-xs text-[#756556] leading-relaxed">
          บัญชี Google ปัจจุบัน ({googleUser?.email}) ไม่ใช่บัญชีเจ้าของร้าน (
          {settings.ownerEmail}) จึงไม่สามารถเข้าดูหน้าแดชบอร์ดได้
        </p>
      </div>
    );
  }

  if (!isAdminUnlocked) {
    return (
      <AdminPinGate
        expectedPin={settings.adminPin}
        expectedPinHash={settings.adminPinHash}
        sectionLabel="แดชบอร์ดเจ้าของร้าน (เฉพาะเจ้าของร้านเท่านั้น)"
        onUnlock={onUnlockAdmin}
      />
    );
  }

  const sheetUrl = settings.spreadsheetId
    ? `https://docs.google.com/spreadsheets/d/${settings.spreadsheetId}/edit`
    : '';

  const handleCopySheetLink = async () => {
    if (!sheetUrl) return;
    await navigator.clipboard.writeText(sheetUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleAbsentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = settings.employees.find((item) => item.id === absentEmpId);
    if (!emp) return;
    setShowAbsentModal(false);
    await onMarkAbsent(emp, absentDate, absentNote.trim() || 'ขาดงาน');
    setAbsentNote('ไม่มาทำงานโดยไม่แจ้งล่วงหน้า');
  };

  const openCreateAttendanceModal = () => {
    const defaultEmpId =
      employeeFilter !== 'all'
        ? employeeFilter
        : settings.employees[0]?.id || '';
    setEditingRecord(null);
    setManualEmpId(defaultEmpId);
    setManualDate(periodMode === 'daily' ? selectedDate : getLocalDateKey());
    setManualType('work');
    setManualCheckIn(settings.workStartTime || '10:00');
    setManualCheckOut(settings.workEndTime || '20:00');
    setManualNote('พนักงานลืมสแกนลงเวลา (เจ้าของร้านบันทึกให้)');
    setManualError('');
    setShowAttendanceModal(true);
  };

  const openEditAttendanceModal = (record: AttendanceRecord) => {
    setEditingRecord(record);
    setManualEmpId(record.employeeId);
    setManualDate(record.date);
    setManualType(record.recordType);
    setManualCheckIn(
      toTimeInputHHMM(record.checkInTime) || settings.workStartTime || '10:00'
    );
    setManualCheckOut(toTimeInputHHMM(record.checkOutTime));
    setManualNote(record.note || '');
    setManualError('');
    setShowAttendanceModal(true);
  };

  const manualPreview = useMemo(() => {
    if (manualType === 'absent') {
      return { statusLabel: 'ขาดงาน', lateMinutes: 0, totalHours: 0 };
    }
    if (!manualCheckIn) {
      return { statusLabel: '-', lateMinutes: 0, totalHours: null as number | null };
    }
    const late = calculateLateStatus(
      manualCheckIn,
      settings.workStartTime,
      settings.lateAfterTime
    );
    const totalHours = manualCheckOut
      ? calculateWorkingHours(
          toFullTimeString(manualCheckIn, editingRecord?.checkInTime),
          toFullTimeString(manualCheckOut, editingRecord?.checkOutTime)
        )
      : null;
    return {
      statusLabel: late.statusLabel,
      lateMinutes: late.lateMinutes,
      totalHours,
    };
  }, [
    manualType,
    manualCheckIn,
    manualCheckOut,
    settings.workStartTime,
    settings.lateAfterTime,
    editingRecord,
  ]);

  const handleManualAttendanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualError('');

    const matchedEmp =
      settings.employees.find((item) => item.id === manualEmpId) ||
      (editingRecord
        ? {
            id: editingRecord.employeeId,
            name: editingRecord.employeeName,
            pin: '',
            role: 'พนักงาน',
            email: '',
            active: true,
          }
        : undefined);

    if (!matchedEmp) {
      setManualError('กรุณาเลือกพนักงาน');
      return;
    }
    if (!manualDate) {
      setManualError('กรุณาเลือกวันที่');
      return;
    }
    if (manualType === 'work' && !manualCheckIn) {
      setManualError('กรุณาระบุเวลาเข้างาน');
      return;
    }

    const fullIn =
      manualType === 'work'
        ? toFullTimeString(manualCheckIn, editingRecord?.checkInTime)
        : '-';
    const fullOut =
      manualType === 'work' && manualCheckOut
        ? toFullTimeString(manualCheckOut, editingRecord?.checkOutTime)
        : manualType === 'absent'
          ? '-'
          : '';

    const noteText =
      manualNote.trim() ||
      (editingRecord
        ? 'เจ้าของร้านแก้ไขเวลาทำงาน'
        : 'เจ้าของร้านเพิ่มเวลาทำงานย้อนหลัง');

    setShowAttendanceModal(false);

    await onSaveManualAttendance({
      editingRecordId: editingRecord?.id,
      employee: matchedEmp,
      date: manualDate,
      recordType: manualType,
      checkInTime: fullIn,
      checkOutTime: fullOut,
      lateStatus: manualPreview.statusLabel,
      lateMinutes: manualPreview.lateMinutes,
      totalHours: manualPreview.totalHours,
      note: noteText,
    });
  };

  const openCreateLeaveModal = () => {
    const defaultEmpId =
      employeeFilter !== 'all'
        ? employeeFilter
        : settings.employees[0]?.id || '';
    const defaultDate = periodMode === 'daily' ? selectedDate : getLocalDateKey();
    setEditingLeave(null);
    setLeaveEmpId(defaultEmpId);
    setLeaveTypeInput('ลากิจ');
    setLeaveModeInput('full_day');
    setLeaveStartDate(defaultDate);
    setLeaveEndDate(defaultDate);
    setLeaveHalfPeriod('morning');
    setLeaveHourlyStart('13:00');
    setLeaveHourlyEnd('15:30');
    setLeaveStatusInput('อนุมัติแล้ว');
    setLeaveReasonInput('');
    setLeaveReviewerNoteInput('เจ้าของร้านบันทึกข้อมูลการลาให้');
    setLeaveNotifyEmail(false);
    setLeaveModalError('');
    setShowLeaveModal(true);
  };

  const openEditLeaveModal = (lv: LeaveRequest) => {
    const fallbackDate = /^\d{4}-\d{2}-\d{2}/.test(lv.submittedAt)
      ? lv.submittedAt.slice(0, 10)
      : getLocalDateKey();
    const startD = /^\d{4}-\d{2}-\d{2}$/.test(lv.startDate)
      ? lv.startDate
      : fallbackDate;
    const endD = /^\d{4}-\d{2}-\d{2}$/.test(lv.endDate) ? lv.endDate : startD;

    setEditingLeave(lv);
    setLeaveEmpId(lv.employeeId);
    setLeaveTypeInput(lv.leaveType);
    setLeaveModeInput(lv.durationMode);
    setLeaveStartDate(startD);
    setLeaveEndDate(endD);

    if (lv.durationMode === 'half_day') {
      setLeaveHalfPeriod(
        lv.timeRangeLabel.includes('บ่าย') ? 'afternoon' : 'morning'
      );
    } else {
      setLeaveHalfPeriod('morning');
    }

    if (lv.durationMode === 'hourly') {
      const m = lv.timeRangeLabel.match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/);
      setLeaveHourlyStart(m ? m[1] : '13:00');
      setLeaveHourlyEnd(m ? m[2] : '15:30');
    } else {
      setLeaveHourlyStart('13:00');
      setLeaveHourlyEnd('15:30');
    }

    setLeaveStatusInput(lv.status);
    setLeaveReasonInput(lv.reason || '');
    setLeaveReviewerNoteInput(lv.reviewerNote || '');
    setLeaveNotifyEmail(false);
    setLeaveModalError('');
    setShowLeaveModal(true);
  };

  const manualLeaveMetrics = useMemo(
    () =>
      calculateLeaveMetrics({
        mode: leaveModeInput,
        startDate: leaveStartDate,
        endDate: leaveModeInput === 'full_day' ? leaveEndDate : leaveStartDate,
        halfDayPeriod: leaveHalfPeriod,
        hourlyStart: leaveHourlyStart,
        hourlyEnd: leaveHourlyEnd,
        workStartTime: settings.workStartTime,
        workEndTime: settings.workEndTime,
      }),
    [
      leaveModeInput,
      leaveStartDate,
      leaveEndDate,
      leaveHalfPeriod,
      leaveHourlyStart,
      leaveHourlyEnd,
      settings.workStartTime,
      settings.workEndTime,
    ]
  );

  const selectedLeaveModalEmp = useMemo(
    () => settings.employees.find((e) => e.id === leaveEmpId) || null,
    [settings.employees, leaveEmpId]
  );

  const handleManualLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeaveModalError('');

    const matchedEmp =
      selectedLeaveModalEmp ||
      (editingLeave
        ? {
            id: editingLeave.employeeId,
            name: editingLeave.employeeName,
            pin: '',
            role: 'พนักงาน',
            email: '',
            active: true,
          }
        : null);

    if (!matchedEmp) {
      setLeaveModalError('กรุณาเลือกพนักงาน');
      return;
    }
    if (!manualLeaveMetrics.isValid) {
      setLeaveModalError(manualLeaveMetrics.error || 'กรุณาตรวจสอบวันที่และช่วงเวลาการลา');
      return;
    }
    if (!leaveReasonInput.trim()) {
      setLeaveModalError('กรุณากรอกเหตุผลการลา');
      return;
    }

    setShowLeaveModal(false);

    await onSaveManualLeave({
      editingLeaveId: editingLeave?.id,
      employee: matchedEmp,
      leaveType: leaveTypeInput,
      durationMode: leaveModeInput,
      durationModeLabel: manualLeaveMetrics.durationModeLabel,
      startDate: leaveStartDate,
      endDate: leaveModeInput === 'full_day' ? leaveEndDate : leaveStartDate,
      dateRangeLabel: manualLeaveMetrics.dateRangeLabel,
      timeRangeLabel: manualLeaveMetrics.timeRangeLabel,
      amountLabel: manualLeaveMetrics.amountLabel,
      amountHours: manualLeaveMetrics.amountHours,
      amountDays: manualLeaveMetrics.amountDays,
      reason: leaveReasonInput.trim(),
      status: leaveStatusInput,
      reviewerNote: leaveReviewerNoteInput.trim(),
      notifyEmployeeEmail:
        leaveNotifyEmail && Boolean(matchedEmp.email) && isGoogleConnected,
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <section className="bg-white border border-[#E5DCCF] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-[#2C221A]">
              แดชบอร์ดเจ้าของร้าน (Owner Only)
            </h2>
            <p className="text-xs text-[#756556] mt-0.5">
              ตรวจสอบบันทึกเข้า-ออกงาน รูปถ่ายยืนยันตัวตน อนุมัติใบลา และส่งออกข้อมูล
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Daily / Monthly Segmented Control */}
            <div className="flex items-center p-1 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF]">
              <button
                type="button"
                onClick={() => setPeriodMode('daily')}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  periodMode === 'daily'
                    ? 'bg-[#8B6F4E] text-white'
                    : 'text-[#5C4430] hover:bg-[#F3ECE2]'
                }`}
              >
                รายวัน
              </button>
              <button
                type="button"
                onClick={() => setPeriodMode('monthly')}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  periodMode === 'monthly'
                    ? 'bg-[#8B6F4E] text-white'
                    : 'text-[#5C4430] hover:bg-[#F3ECE2]'
                }`}
              >
                รายเดือน
              </button>
            </div>

            {periodMode === 'daily' ? (
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-10 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-xs font-mono-tabular text-[#2C221A]"
              />
            ) : (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="h-10 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-xs font-mono-tabular text-[#2C221A]"
              />
            )}

            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              className="h-10 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-xs text-[#2C221A]"
            >
              <option value="all">พนักงานทุกคน</option>
              {settings.employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onLockAdmin}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-[#D7CBB9] text-xs font-medium text-[#756556] hover:bg-[#FAF7F2] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>ล็อกหน้าจอ</span>
            </button>
          </div>
        </div>

        {/* Google Sheet Quick Link Bar */}
        <div className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {sheetUrl ? (
            <>
              <div className="text-xs text-[#5C4430] min-w-0 space-y-1">
                <div>
                  <span className="font-semibold text-[#2C221A]">ลิงก์ Google Sheet (3 แท็บ): </span>
                  <a
                    href={sheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#8B6F4E] underline break-all font-mono-tabular"
                  >
                    {sheetUrl}
                  </a>
                </div>
                <p className="text-[11px] text-[#756556]">
                  {isGoogleConnected
                    ? 'เชื่อมต่อ Google แล้ว — ข้อมูลเข้า-ออกงานและใบลาจากมือถือจะซิงค์เข้า Google Sheets อัตโนมัติ'
                    : 'กด Sign in with Google เพื่อให้ระบบซิงค์ข้อมูลจากมือถือพนักงานเข้า Google Sheets และส่งอีเมลอัตโนมัติ'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopySheetLink}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#D7CBB9] bg-white hover:bg-[#F3ECE2] text-xs font-medium text-[#5C4430] inline-flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedLink ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}</span>
                </button>
                <a
                  href={sheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <span>เปิด Google Sheet</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs text-[#5C4430]">
                {!googleUser
                  ? `กรุณา Sign in with Google (${settings.ownerEmail}) เพื่อซิงค์ข้อมูล Real-time ข้ามเครื่องและสร้าง Google Sheet`
                  : 'ยังไม่ได้สร้างไฟล์ Google Sheet ในบัญชี Google ของร้าน'}
              </p>
              <button
                type="button"
                onClick={() =>
                  isGoogleConnected ? onSetupOrSyncSheet('auto') : onGoogleSignIn()
                }
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-xs font-medium whitespace-nowrap"
              >
                {isGoogleConnected
                  ? 'สร้าง Google Sheet 3 แท็บและรับลิงก์'
                  : 'Sign in with Google เพื่อเชื่อมต่อระบบ'}
              </button>
            </>
          )}
        </div>
      </section>

      {/* Summary Stats Grid */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-white border border-[#E5DCCF] rounded-2xl p-4">
          <p className="text-xs text-[#756556]">เข้างานปกติ</p>
          <p className="text-2xl font-semibold text-[#15803D] font-mono-tabular mt-1">
            {stats.normalCount} <span className="text-xs font-normal text-[#756556]">ครั้ง</span>
          </p>
        </div>

        <div className="bg-white border border-[#E5DCCF] rounded-2xl p-4">
          <p className="text-xs text-[#756556]">มาสาย</p>
          <p className="text-2xl font-semibold text-[#B45309] font-mono-tabular mt-1">
            {stats.lateCount} <span className="text-xs font-normal text-[#756556]">ครั้ง</span>
          </p>
          <p className="text-[11px] text-[#756556] font-mono-tabular mt-0.5">
            รวม {stats.totalLateMinutes} นาที
          </p>
        </div>

        <div className="bg-white border border-[#E5DCCF] rounded-2xl p-4">
          <p className="text-xs text-[#756556]">ขาดงาน</p>
          <p className="text-2xl font-semibold text-[#B91C1C] font-mono-tabular mt-1">
            {stats.absentCount} <span className="text-xs font-normal text-[#756556]">ครั้ง</span>
          </p>
        </div>

        <div className="bg-white border border-[#E5DCCF] rounded-2xl p-4">
          <p className="text-xs text-[#756556]">ชั่วโมงทำงานรวม</p>
          <p className="text-2xl font-semibold text-[#2C221A] font-mono-tabular mt-1">
            {stats.totalWorkHours.toFixed(1)} <span className="text-xs font-normal text-[#756556]">ชม.</span>
          </p>
        </div>

        <div className="col-span-2 lg:col-span-1 bg-white border border-[#E5DCCF] rounded-2xl p-4">
          <p className="text-xs text-[#756556]">ยอดลาอนุมัติ (วัน/ชม.)</p>
          <div className="text-xs text-[#2C221A] font-mono-tabular mt-1.5 space-y-0.5">
            <div>ลากิจ: {stats.leaveByType.ลากิจ.days} วัน ({stats.leaveByType.ลากิจ.hours} ชม.)</div>
            <div>ลาป่วย: {stats.leaveByType.ลาป่วย.days} วัน ({stats.leaveByType.ลาป่วย.hours} ชม.)</div>
            <div>พักร้อน: {stats.leaveByType.ลาพักร้อน.days} วัน ({stats.leaveByType.ลาพักร้อน.hours} ชม.)</div>
          </div>
        </div>
      </section>

      {/* Pending Leave Requests */}
      <section className="bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[#2C221A]">
              คำขอลาที่รออนุมัติ ({pendingLeaves.length})
            </h3>
            <p className="text-xs text-[#756556] mt-0.5">
              กดอนุมัติหรือไม่อนุมัติเพื่ออัปเดตสถานะลงในแท็บ Leave_Requests และส่งอีเมลแจ้งผลให้พนักงาน
            </p>
          </div>
          {!isGoogleConnected && pendingLeaves.length > 0 && (
            <button
              type="button"
              onClick={onGoogleSignIn}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-xs font-medium text-[#5C4430] inline-flex items-center gap-1.5 shrink-0"
            >
              <Mail className="w-3.5 h-3.5 text-[#8B6F4E]" />
              <span>เชื่อมต่อ Google เพื่อส่งเมลแจ้งพนักงาน</span>
            </button>
          )}
        </div>

        {pendingLeaves.length === 0 ? (
          <div className="p-5 rounded-xl bg-[#FAF7F2] border border-dashed border-[#D7CBB9] text-center text-xs text-[#756556]">
            ไม่มีคำขอลาที่รอการอนุมัติในขณะนี้
          </div>
        ) : (
          <div className="divide-y divide-[#F3ECE2] border border-[#E5DCCF] rounded-xl overflow-hidden">
            {pendingLeaves.map((lv) => {
              const targetEmp = settings.employees.find((e) => e.id === lv.employeeId);
              const effectiveEmail =
                reviewEmails[lv.id] !== undefined
                  ? reviewEmails[lv.id]
                  : targetEmp?.email || '';

              return (
                <div
                  key={lv.id}
                  className="p-4 bg-white flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#2C221A]">
                      <span>{lv.employeeName}</span>
                      <span className="text-[#8B6F4E]">·</span>
                      <span>{lv.leaveType}</span>
                      <span className="text-[#8B6F4E]">·</span>
                      <span className="font-mono-tabular text-xs font-medium text-[#5C4430]">
                        {lv.durationModeLabel} ({lv.amountLabel})
                      </span>
                    </div>
                    <div className="text-xs text-[#756556]">
                      วันที่ลา: {lv.dateRangeLabel} · ช่วงเวลา: {lv.timeRangeLabel}
                    </div>
                    <div className="text-xs text-[#5C4430]">เหตุผล: {lv.reason}</div>
                    <div className="text-xs text-[#756556] flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-[#8B6F4E] shrink-0" />
                      {targetEmp?.email ? (
                        <span>อีเมลแจ้งผลพนักงาน: {targetEmp.email}</span>
                      ) : (
                        <span className="text-[#B45309]">
                          ยังไม่ได้ระบุอีเมลพนักงาน (กรอกอีเมลด้านขวาเพื่อส่งผลทางเมล)
                        </span>
                      )}
                    </div>
                    {lv.evidenceUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          onViewPhoto(lv.evidenceUrl, `หลักฐานการลา - ${lv.employeeName}`)
                        }
                        className="text-xs text-[#8B6F4E] hover:underline inline-flex items-center gap-1 pt-0.5"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>เปิดดูรูปถ่ายหลักฐาน</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 shrink-0">
                    {!targetEmp?.email && (
                      <input
                        type="email"
                        placeholder="อีเมลพนักงาน (สำหรับส่งผล)"
                        value={effectiveEmail}
                        onChange={(e) =>
                          setReviewEmails((prev) => ({
                            ...prev,
                            [lv.id]: e.target.value,
                          }))
                        }
                        className="h-10 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-xs text-[#2C221A]"
                      />
                    )}
                    <input
                      type="text"
                      placeholder="หมายเหตุ (ไม่บังคับ)"
                      value={reviewNotes[lv.id] || ''}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [lv.id]: e.target.value }))
                      }
                      className="h-10 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-xs text-[#2C221A]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onReviewLeave(
                          lv,
                          'อนุมัติแล้ว',
                          reviewNotes[lv.id] || '',
                          effectiveEmail.trim()
                        )
                      }
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>อนุมัติ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onReviewLeave(
                          lv,
                          'ไม่อนุมัติ',
                          reviewNotes[lv.id] || '',
                          effectiveEmail.trim()
                        )
                      }
                      className="min-h-[40px] px-4 py-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>ไม่อนุมัติ</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Attendance Log + Export + Mark Absent */}
      <section className="bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#2C221A]">
              บันทึกเวลาเข้า-ออกงาน ({filteredAttendance.length})
            </h3>
            <p className="text-xs text-[#756556] mt-0.5">
              ช่วงข้อมูล:{' '}
              {periodMode === 'daily'
                ? formatThaiDateFromKey(selectedDate)
                : `เดือน ${selectedMonth}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openCreateAttendanceModal}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#8B6F4E] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-[#5C4430] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-[#8B6F4E]" />
              <span>เพิ่มเวลาทำงาน (ย้อนหลัง)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!absentEmpId && settings.employees.length > 0) {
                  setAbsentEmpId(settings.employees[0].id);
                }
                setAbsentDate(periodMode === 'daily' ? selectedDate : getLocalDateKey());
                setShowAbsentModal(true);
              }}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <UserX className="w-3.5 h-3.5" />
              <span>บันทึกขาดงาน (Absent)</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportAttendanceCsv(
                  filteredAttendance,
                  `saploen-attendance-${periodMode === 'daily' ? selectedDate : selectedMonth}`
                )
              }
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-[#5C4430] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportAttendanceExcel(
                  filteredAttendance,
                  `saploen-attendance-${periodMode === 'daily' ? selectedDate : selectedMonth}`
                )
              }
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Excel</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportLeaveCsv(
                  filteredLeaves,
                  `saploen-leaves-${periodMode === 'daily' ? selectedDate : selectedMonth}`
                )
              }
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D7CBB9] bg-white hover:bg-[#FAF7F2] text-[#5C4430] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export ใบลา CSV</span>
            </button>
          </div>
        </div>

        {filteredAttendance.length === 0 ? (
          <div className="p-8 rounded-xl bg-[#FAF7F2] border border-dashed border-[#D7CBB9] text-center space-y-1">
            <p className="text-sm font-medium text-[#2C221A]">
              ไม่พบบันทึกการลงเวลาในช่วงที่เลือก
            </p>
            <p className="text-xs text-[#756556]">
              เมื่อพนักงานกดเข้า-ออกงาน หรือมีการบันทึกขาดงาน ข้อมูลจะแสดงในตารางนี้
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#E5DCCF] rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAF7F2] border-b border-[#E5DCCF] text-[#5C4430]">
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">วันที่</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">พนักงาน</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">เข้างาน / พิกัด</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">สถานะ</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">ออกงาน / พิกัด</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap text-right">
                    ชั่วโมงรวม
                  </th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap text-center">
                    รูปถ่ายยืนยัน
                  </th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap text-center">
                    จัดการ
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE2] bg-white">
                {filteredAttendance.map((r) => (
                  <tr key={r.id} className="hover:bg-[#FAF7F2]/60 transition-colors">
                    <td className="py-3 px-3.5 font-mono-tabular whitespace-nowrap text-[#2C221A]">
                      {r.date}
                    </td>
                    <td className="py-3 px-3.5 font-medium text-[#2C221A] whitespace-nowrap">
                      {r.employeeName}
                    </td>
                    <td className="py-3 px-3.5">
                      <div className="font-mono-tabular font-medium text-[#2C221A]">
                        {r.checkInTime}
                      </div>
                      {r.recordType === 'work' && (
                        <div className="text-[11px] text-[#756556] font-mono-tabular">
                          {r.checkInCoords}
                          {r.checkInDistance !== null ? ` (${r.checkInDistance} ม.)` : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          r.recordType === 'absent'
                            ? 'text-[#B91C1C]'
                            : r.lateMinutes > 0
                              ? 'text-[#B45309]'
                              : 'text-[#15803D]'
                        }`}
                      >
                        {r.lateStatus}
                      </span>
                      {r.note && (
                        <div className="text-[11px] text-[#756556] max-w-[160px] truncate">
                          {r.note}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3.5">
                      <div className="font-mono-tabular font-medium text-[#2C221A]">
                        {r.checkOutTime || '-'}
                      </div>
                      {r.checkOutCoords && (
                        <div className="text-[11px] text-[#756556] font-mono-tabular">
                          {r.checkOutCoords}
                          {r.checkOutDistance !== null ? ` (${r.checkOutDistance} ม.)` : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono-tabular font-medium text-[#2C221A] whitespace-nowrap">
                      {formatHoursLabel(r.totalHours)}
                    </td>
                    <td className="py-3 px-3.5 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {r.checkInPhotoUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              onViewPhoto(
                                r.checkInPhotoUrl,
                                `รูปเข้างาน · ${r.employeeName} (${r.date})`
                              )
                            }
                            className="px-2.5 py-1 rounded-lg border border-[#D7CBB9] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-[#5C4430] inline-flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" />
                            <span>เข้า</span>
                          </button>
                        ) : (
                          <span className="text-[#A89A8B]">-</span>
                        )}
                        {r.checkOutPhotoUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              onViewPhoto(
                                r.checkOutPhotoUrl,
                                `รูปออกงาน · ${r.employeeName} (${r.date})`
                              )
                            }
                            className="px-2.5 py-1 rounded-lg border border-[#D7CBB9] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-[#5C4430] inline-flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" />
                            <span>ออก</span>
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3.5 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditAttendanceModal(r)}
                        className="px-2.5 py-1 rounded-lg border border-[#D7CBB9] bg-white hover:bg-[#FAF7F2] text-[#5C4430] font-medium inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>แก้ไข</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Leave History & Management (Owner Edit / Add / Delete) */}
      <section className="bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[#8B6F4E]" />
              <h3 className="text-base font-semibold text-[#2C221A]">
                ประวัติการลาทั้งหมดและแก้ไขข้อมูลการลา ({displayedLeaves.length})
              </h3>
            </div>
            <p className="text-xs text-[#756556] mt-0.5">
              ช่วงข้อมูล:{' '}
              {periodMode === 'daily'
                ? formatThaiDateFromKey(selectedDate)
                : `เดือน ${selectedMonth}`}{' '}
              · เจ้าของร้านสามารถกด “แก้ไข” เพื่อปรับวันที่ ประเภท จำนวนชั่วโมง หรือสถานะได้
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center p-1 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF]">
              {(
                [
                  { id: 'all', label: 'ทั้งหมด' },
                  { id: 'รออนุมัติ', label: 'รออนุมัติ' },
                  { id: 'อนุมัติแล้ว', label: 'อนุมัติแล้ว' },
                  { id: 'ไม่อนุมัติ', label: 'ไม่อนุมัติ' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setLeaveStatusFilter(st.id)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    leaveStatusFilter === st.id
                      ? 'bg-[#8B6F4E] text-white'
                      : 'text-[#5C4430] hover:bg-[#F3ECE2]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={openCreateLeaveModal}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#8B6F4E] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-[#5C4430] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-[#8B6F4E]" />
              <span>เพิ่มการลาให้พนักงาน</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportLeaveCsv(
                  displayedLeaves,
                  `saploen-leaves-${periodMode === 'daily' ? selectedDate : selectedMonth}`
                )
              }
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D7CBB9] bg-white hover:bg-[#FAF7F2] text-[#5C4430] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {displayedLeaves.length === 0 ? (
          <div className="p-8 rounded-xl bg-[#FAF7F2] border border-dashed border-[#D7CBB9] text-center space-y-1">
            <p className="text-sm font-medium text-[#2C221A]">
              ไม่พบประวัติการลาในช่วงที่เลือก
            </p>
            <p className="text-xs text-[#756556]">
              รายการแจ้งลาของพนักงาน (ทั้งที่รออนุมัติ อนุมัติแล้ว และไม่อนุมัติ) จะแสดงในตารางนี้
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#E5DCCF] rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#FAF7F2] border-b border-[#E5DCCF] text-[#5C4430]">
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">วันที่ส่ง / วันที่ลา</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">พนักงาน</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">ประเภท / รูปแบบ</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">ช่วงเวลา / จำนวน</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">เหตุผล / หมายเหตุ</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap">สถานะ</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap text-center">หลักฐาน</th>
                  <th className="py-3 px-3.5 font-semibold whitespace-nowrap text-center">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3ECE2] bg-white">
                {displayedLeaves.map((lv) => (
                  <tr key={lv.id} className="hover:bg-[#FAF7F2]/60 transition-colors">
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <div className="font-medium text-[#2C221A]">{lv.dateRangeLabel}</div>
                      <div className="text-[11px] text-[#756556] font-mono-tabular">
                        ส่ง: {lv.submittedAt}
                      </div>
                    </td>
                    <td className="py-3 px-3.5 font-medium text-[#2C221A] whitespace-nowrap">
                      {lv.employeeName}
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <div className="font-medium text-[#2C221A]">{lv.leaveType}</div>
                      <div className="text-[11px] text-[#756556]">{lv.durationModeLabel}</div>
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <div className="font-mono-tabular font-medium text-[#2C221A]">
                        {lv.amountLabel}
                      </div>
                      <div className="text-[11px] text-[#756556]">{lv.timeRangeLabel}</div>
                    </td>
                    <td className="py-3 px-3.5 max-w-[220px]">
                      <div className="text-[#2C221A] truncate" title={lv.reason}>
                        {lv.reason}
                      </div>
                      {lv.reviewerNote && (
                        <div className="text-[11px] text-[#756556] truncate" title={lv.reviewerNote}>
                          หมายเหตุ: {lv.reviewerNote}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3.5 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          lv.status === 'อนุมัติแล้ว'
                            ? 'text-[#15803D]'
                            : lv.status === 'ไม่อนุมัติ'
                              ? 'text-[#B91C1C]'
                              : 'text-[#B45309]'
                        }`}
                      >
                        {lv.status}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 text-center whitespace-nowrap">
                      {lv.evidenceUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            onViewPhoto(lv.evidenceUrl, `หลักฐานการลา · ${lv.employeeName}`)
                          }
                          className="px-2.5 py-1 rounded-lg border border-[#D7CBB9] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-[#5C4430] inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" />
                          <span>เปิดดู</span>
                        </button>
                      ) : (
                        <span className="text-[#A89A8B]">-</span>
                      )}
                    </td>
                    <td className="py-3 px-3.5 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditLeaveModal(lv)}
                        className="px-2.5 py-1 rounded-lg border border-[#D7CBB9] bg-white hover:bg-[#FAF7F2] text-[#5C4430] font-medium inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>แก้ไข</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Storage Optimization & Old Data Cleanup */}
      <section className="bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-5 h-5 text-[#8B6F4E]" />
            <div>
              <h3 className="text-base font-semibold text-[#2C221A]">
                จัดการพื้นที่เก็บข้อมูลและล้างรูปเก่า
              </h3>
              <p className="text-xs text-[#756556] mt-0.5">
                ย้ายรูปถ่ายจากมือถือไปเก็บใน Google Drive อัตโนมัติ และล้างรูปหรือข้อมูลเก่าเกิน 3–6 เดือนเพื่อประหยัดพื้นที่
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isOffloadingPhotos}
            onClick={() =>
              isGoogleConnected ? onOffloadPhotosToDrive() : onGoogleSignIn()
            }
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-xs font-medium text-[#5C4430] inline-flex items-center justify-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
          >
            <UploadCloud className="w-4 h-4 text-[#8B6F4E]" />
            <span>
              {isOffloadingPhotos
                ? 'กำลังย้ายรูปเข้า Google Drive...'
                : isGoogleConnected
                  ? 'ย้ายรูปเข้า Google Drive ตอนนี้'
                  : 'เชื่อมต่อ Google เพื่อย้ายรูปเข้า Drive'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#756556]">รูปที่ยังค้างในฐานข้อมูล (รอส่งเข้า Drive)</p>
              <p className="text-lg font-semibold text-[#2C221A] font-mono-tabular mt-0.5">
                {storageSummary.inlineCount} รูป{' '}
                <span className="text-xs font-normal text-[#756556]">
                  ({storageSummary.sizeLabel})
                </span>
              </p>
            </div>
            <span
              className={`text-[11px] font-medium px-2.5 py-1 rounded-lg ${
                storageSummary.inlineCount === 0
                  ? 'bg-[#F0FDF4] text-[#15803D]'
                  : 'bg-[#FFFBEB] text-[#B45309]'
              }`}
            >
              {storageSummary.inlineCount === 0 ? 'พื้นที่โล่งแล้ว' : 'พร้อมย้ายอัตโนมัติ'}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] flex items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[#756556]">รูปที่เก็บเป็นลิงก์ Google Drive แล้ว</p>
              <p className="text-lg font-semibold text-[#15803D] font-mono-tabular mt-0.5">
                {storageSummary.driveLinkCount} รูป
              </p>
            </div>
            <span className="text-[11px] text-[#756556]">แทบไม่กินพื้นที่ฐานข้อมูล</span>
          </div>
        </div>

        <div className="pt-4 border-t border-[#F3ECE2] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[#5C4430]">เลือกช่วงเวลาล้างข้อมูล:</span>
              <div className="inline-flex rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] p-1">
                {(
                  [
                    { id: 'month', label: 'ตามเดือนที่เลือก' },
                    { id: 'older_3m', label: 'เก่ากว่า 3 เดือน' },
                    { id: 'older_6m', label: 'เก่ากว่า 6 เดือน' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCleanupScope(opt.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      cleanupScope === opt.id
                        ? 'bg-white text-[#2C221A] shadow-xs border border-[#D7CBB9]'
                        : 'text-[#756556] hover:text-[#2C221A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {cleanupScope === 'month' && (
                <input
                  type="month"
                  value={cleanupMonth}
                  onChange={(e) => setCleanupMonth(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-xs font-mono-tabular text-[#2C221A]"
                />
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="text-xs text-[#5C4430] space-y-0.5">
              <p>
                ช่วง <strong className="text-[#2C221A]">{cleanupPreview.scopeLabel}</strong>: พบประวัติลงเวลาและใบลารวม{' '}
                <strong className="font-mono-tabular text-[#2C221A]">
                  {cleanupPreview.totalRecordsCount}
                </strong>{' '}
                รายการ (มีรูปถ่าย/หลักฐาน{' '}
                <strong className="font-mono-tabular text-[#2C221A]">
                  {cleanupPreview.photoCount}
                </strong>{' '}
                รูป)
              </p>
              <p className="text-[11px] text-[#756556]">
                แนะนำให้กด &ldquo;ล้างเฉพาะรูปเก่า&rdquo; เพื่อเก็บประวัติเวลาเข้า-ออกงานและใบลาไว้ดูย้อนหลังได้ หรือซิงค์ Google Sheets ก่อนลบรายการเก่าทั้งหมด
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={cleanupPreview.photoCount === 0}
                onClick={() =>
                  onCleanupOldData({
                    mode: 'clear_photos',
                    scopeLabel: cleanupPreview.scopeLabel,
                    targetAttendanceIds: cleanupPreview.photoAttendanceIds,
                    targetLeaveIds: cleanupPreview.photoLeaveIds,
                  })
                }
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#D7CBB9] bg-white hover:bg-[#F3ECE2] text-xs font-medium text-[#5C4430] inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <ImageOff className="w-3.5 h-3.5 text-[#8B6F4E]" />
                <span>ล้างเฉพาะรูปเก่า ({cleanupPreview.photoCount})</span>
              </button>

              <button
                type="button"
                disabled={cleanupPreview.totalRecordsCount === 0}
                onClick={() =>
                  onCleanupOldData({
                    mode: 'delete_records',
                    scopeLabel: cleanupPreview.scopeLabel,
                    targetAttendanceIds: cleanupPreview.matchedAttendanceIds,
                    targetLeaveIds: cleanupPreview.matchedLeaveIds,
                  })
                }
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-xs font-medium text-[#B91C1C] inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>ลบรายการเก่าทั้งหมด ({cleanupPreview.totalRecordsCount})</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Mark Absent Modal */}
      {showAbsentModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#2C221A]/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleAbsentSubmit}
            className="w-full sm:max-w-md bg-white border border-[#E5DCCF] rounded-t-3xl sm:rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-5 h-5 text-[#B91C1C]" />
                <h3 className="text-base font-semibold text-[#2C221A]">
                  บันทึกพนักงานขาดงาน (Absent)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAbsentModal(false)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#756556] hover:bg-[#FAF7F2]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {settings.employees.length === 0 ? (
              <p className="text-xs text-[#756556]">
                ยังไม่มีรายชื่อพนักงาน กรุณาเพิ่มพนักงานในหน้าตั้งค่าก่อน
              </p>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#5C4430] mb-1">
                    เลือกพนักงาน
                  </label>
                  <select
                    value={absentEmpId}
                    onChange={(e) => setAbsentEmpId(e.target.value)}
                    required
                    className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A]"
                  >
                    <option value="">-- เลือกพนักงาน --</option>
                    {settings.employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5C4430] mb-1">
                    วันที่ขาดงาน
                  </label>
                  <input
                    type="date"
                    value={absentDate}
                    onChange={(e) => setAbsentDate(e.target.value)}
                    required
                    className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5C4430] mb-1">
                    หมายเหตุ
                  </label>
                  <input
                    type="text"
                    value={absentNote}
                    onChange={(e) => setAbsentNote(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A]"
                  />
                </div>

                <div className="flex gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAbsentModal(false)}
                    className="flex-1 min-h-[44px] rounded-xl border border-[#D7CBB9] text-sm font-medium text-[#5C4430]"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    className="flex-1 min-h-[44px] rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-sm font-medium"
                  >
                    บันทึกขาดงาน
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      )}
      {/* Add / Edit Attendance Modal (Owner Override for Forgotten Scans) */}
      {showAttendanceModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#2C221A]/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleManualAttendanceSubmit}
            className="w-full sm:max-w-lg bg-white border border-[#E5DCCF] rounded-t-3xl sm:rounded-2xl p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Clock className="w-5 h-5 text-[#8B6F4E]" />
                <h3 className="text-base font-semibold text-[#2C221A]">
                  {editingRecord
                    ? 'แก้ไขเวลาเข้า-ออกงาน'
                    : 'เพิ่มเวลาทำงาน (กรณีพนักงานลืมสแกน)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAttendanceModal(false)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#756556] hover:bg-[#FAF7F2]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {settings.employees.length === 0 && !editingRecord ? (
              <p className="text-xs text-[#756556]">
                ยังไม่มีรายชื่อพนักงาน กรุณาเพิ่มพนักงานในหน้าตั้งค่าร้านก่อน
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5C4430] mb-1">
                      พนักงาน
                    </label>
                    <select
                      value={manualEmpId}
                      onChange={(e) => setManualEmpId(e.target.value)}
                      disabled={Boolean(editingRecord)}
                      required
                      className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A] disabled:opacity-70"
                    >
                      <option value="">-- เลือกพนักงาน --</option>
                      {settings.employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#5C4430] mb-1">
                      วันที่ทำงาน
                    </label>
                    <input
                      type="date"
                      value={manualDate}
                      onChange={(e) => setManualDate(e.target.value)}
                      required
                      className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5C4430] mb-1.5">
                    ประเภทบันทึก
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setManualType('work')}
                      className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-medium transition-colors ${
                        manualType === 'work'
                          ? 'border-[#8B6F4E] bg-[#F5EFE6] text-[#2C221A]'
                          : 'border-[#E5DCCF] bg-white text-[#756556]'
                      }`}
                    >
                      บันทึกเวลาทำงานจริง
                    </button>
                    <button
                      type="button"
                      onClick={() => setManualType('absent')}
                      className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-medium transition-colors ${
                        manualType === 'absent'
                          ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                          : 'border-[#E5DCCF] bg-white text-[#756556]'
                      }`}
                    >
                      เปลี่ยนเป็นขาดงาน (Absent)
                    </button>
                  </div>
                </div>

                {manualType === 'work' && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[#5C4430] mb-1">
                          เวลาเข้างานจริง
                        </label>
                        <input
                          type="time"
                          value={manualCheckIn}
                          onChange={(e) => setManualCheckIn(e.target.value)}
                          required
                          className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-xs font-medium text-[#5C4430]">
                            เวลาออกงานจริง (เว้นว่างได้ถ้ายังไม่เลิก)
                          </label>
                          {manualCheckOut && (
                            <button
                              type="button"
                              onClick={() => setManualCheckOut('')}
                              className="text-[11px] text-[#8B6F4E] hover:underline"
                            >
                              ล้างเวลาออก
                            </button>
                          )}
                        </div>
                        <input
                          type="time"
                          value={manualCheckOut}
                          onChange={(e) => setManualCheckOut(e.target.value)}
                          className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
                        />
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        สถานะเข้างาน:{' '}
                        <strong
                          className={
                            manualPreview.lateMinutes > 0
                              ? 'text-[#B45309]'
                              : 'text-[#15803D]'
                          }
                        >
                          {manualPreview.statusLabel}
                        </strong>
                      </div>
                      <div className="font-mono-tabular">
                        ชั่วโมงทำงานรวม:{' '}
                        <strong className="text-[#2C221A]">
                          {formatHoursLabel(manualPreview.totalHours)}
                        </strong>
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#5C4430] mb-1">
                    หมายเหตุ (เช่น ลืมสแกนเข้า-ออกงาน)
                  </label>
                  <input
                    type="text"
                    value={manualNote}
                    onChange={(e) => setManualNote(e.target.value)}
                    placeholder="เช่น พนักงานลืมสแกนออก เจ้าของร้านแก้ไขตามเวลาจริง"
                    className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A]"
                  />
                </div>

                {manualError && (
                  <p className="text-xs text-[#B91C1C]">{manualError}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  {editingRecord ? (
                    <button
                      type="button"
                      onClick={() => {
                        const target = editingRecord;
                        setShowAttendanceModal(false);
                        onDeleteAttendance(target);
                      }}
                      className="min-h-[44px] px-3.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>ลบรายการ</span>
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => setShowAttendanceModal(false)}
                      className="min-h-[44px] px-4 rounded-xl border border-[#D7CBB9] text-sm font-medium text-[#5C4430]"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="submit"
                      className="min-h-[44px] px-5 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-sm font-medium"
                    >
                      บันทึกเวลาตามจริง
                    </button>
                  </div>
                </div>
              </>
            )}
          </form>
        </div>
      )}

      {/* Add / Edit Leave Request Modal (Owner Leave Management) */}
      {showLeaveModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#2C221A]/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleManualLeaveSubmit}
            className="w-full sm:max-w-lg bg-white border border-[#E5DCCF] rounded-t-3xl sm:rounded-2xl p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <CalendarDays className="w-5 h-5 text-[#8B6F4E]" />
                <h3 className="text-base font-semibold text-[#2C221A]">
                  {editingLeave ? 'แก้ไขข้อมูลการลา' : 'เพิ่มข้อมูลการลาให้พนักงาน'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowLeaveModal(false)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#756556] hover:bg-[#FAF7F2]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {settings.employees.length === 0 && !editingLeave ? (
              <p className="text-xs text-[#756556]">
                ยังไม่มีรายชื่อพนักงาน กรุณาเพิ่มพนักงานในหน้าตั้งค่าร้านก่อน
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5C4430] mb-1">
                      พนักงาน
                    </label>
                    <select
                      value={leaveEmpId}
                      onChange={(e) => setLeaveEmpId(e.target.value)}
                      disabled={Boolean(editingLeave)}
                      required
                      className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A] disabled:opacity-70"
                    >
                      <option value="">-- เลือกพนักงาน --</option>
                      {settings.employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#5C4430] mb-1">
                      สถานะอนุมัติ
                    </label>
                    <select
                      value={leaveStatusInput}
                      onChange={(e) => setLeaveStatusInput(e.target.value as LeaveStatus)}
                      className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A]"
                    >
                      <option value="รออนุมัติ">รออนุมัติ</option>
                      <option value="อนุมัติแล้ว">อนุมัติแล้ว</option>
                      <option value="ไม่อนุมัติ">ไม่อนุมัติ</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5C4430] mb-1.5">
                    ประเภทการลา
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['ลากิจ', 'ลาป่วย', 'ลาพักร้อน'] as const).map((tp) => (
                      <button
                        key={tp}
                        type="button"
                        onClick={() => setLeaveTypeInput(tp)}
                        className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                          leaveTypeInput === tp
                            ? 'border-[#8B6F4E] bg-[#8B6F4E] text-white'
                            : 'border-[#E5DCCF] bg-white text-[#5C4430] hover:bg-[#FAF7F2]'
                        }`}
                      >
                        {tp}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5C4430] mb-1.5">
                    รูปแบบช่วงเวลา
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'full_day', label: 'ลาเต็มวัน' },
                        { id: 'half_day', label: 'ลาครึ่งวัน' },
                        { id: 'hourly', label: 'ลารายชั่วโมง' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setLeaveModeInput(m.id)}
                        className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                          leaveModeInput === m.id
                            ? 'border-[#8B6F4E] bg-[#F5EFE6] text-[#2C221A]'
                            : 'border-[#E5DCCF] bg-white text-[#756556] hover:bg-[#FAF7F2]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {leaveModeInput === 'full_day' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#5C4430] mb-1">
                        วันที่เริ่มต้น
                      </label>
                      <input
                        type="date"
                        value={leaveStartDate}
                        onChange={(e) => {
                          setLeaveStartDate(e.target.value);
                          if (e.target.value > leaveEndDate) setLeaveEndDate(e.target.value);
                        }}
                        required
                        className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5C4430] mb-1">
                        วันที่สิ้นสุด
                      </label>
                      <input
                        type="date"
                        value={leaveEndDate}
                        min={leaveStartDate}
                        onChange={(e) => setLeaveEndDate(e.target.value)}
                        required
                        className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
                      />
                    </div>
                  </div>
                )}

                {leaveModeInput === 'half_day' && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-xs font-medium text-[#5C4430] mb-1">
                        วันที่ลา
                      </label>
                      <input
                        type="date"
                        value={leaveStartDate}
                        onChange={(e) => setLeaveStartDate(e.target.value)}
                        required
                        className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setLeaveHalfPeriod('morning')}
                        className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-medium ${
                          leaveHalfPeriod === 'morning'
                            ? 'border-[#8B6F4E] bg-[#F5EFE6] text-[#2C221A]'
                            : 'border-[#E5DCCF] bg-white text-[#756556]'
                        }`}
                      >
                        ครึ่งวันเช้า (10:00 - 15:00)
                      </button>
                      <button
                        type="button"
                        onClick={() => setLeaveHalfPeriod('afternoon')}
                        className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-medium ${
                          leaveHalfPeriod === 'afternoon'
                            ? 'border-[#8B6F4E] bg-[#F5EFE6] text-[#2C221A]'
                            : 'border-[#E5DCCF] bg-white text-[#756556]'
                        }`}
                      >
                        ครึ่งวันบ่าย (15:00 - 20:00)
                      </button>
                    </div>
                  </div>
                )}

                {leaveModeInput === 'hourly' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#5C4430] mb-1">
                        วันที่ลา
                      </label>
                      <input
                        type="date"
                        value={leaveStartDate}
                        onChange={(e) => setLeaveStartDate(e.target.value)}
                        required
                        className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5C4430] mb-1">
                        เวลาเริ่ม
                      </label>
                      <input
                        type="time"
                        value={leaveHourlyStart}
                        onChange={(e) => setLeaveHourlyStart(e.target.value)}
                        required
                        className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5C4430] mb-1">
                        เวลาสิ้นสุด
                      </label>
                      <input
                        type="time"
                        value={leaveHourlyEnd}
                        onChange={(e) => setLeaveHourlyEnd(e.target.value)}
                        required
                        className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
                      />
                    </div>
                  </div>
                )}

                <div className="p-3 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] flex items-center justify-between text-xs">
                  <span className="text-[#756556]">ยอดที่คำนวณอัตโนมัติ:</span>
                  <span className="font-semibold text-[#2C221A] font-mono-tabular">
                    {manualLeaveMetrics.isValid
                      ? `${manualLeaveMetrics.amountLabel} (${manualLeaveMetrics.dateRangeLabel})`
                      : manualLeaveMetrics.error}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5C4430] mb-1">
                    เหตุผลการลา
                  </label>
                  <textarea
                    rows={2}
                    value={leaveReasonInput}
                    onChange={(e) => setLeaveReasonInput(e.target.value)}
                    placeholder="ระบุเหตุผลการลา..."
                    required
                    className="w-full p-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5C4430] mb-1">
                    หมายเหตุผู้อนุมัติ / เจ้าของร้าน
                  </label>
                  <input
                    type="text"
                    value={leaveReviewerNoteInput}
                    onChange={(e) => setLeaveReviewerNoteInput(e.target.value)}
                    placeholder="หมายเหตุเพิ่มเติม (ถ้ามี)"
                    className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A]"
                  />
                </div>

                {selectedLeaveModalEmp?.email && isGoogleConnected && (
                  <label className="flex items-center gap-2 text-xs text-[#5C4430] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={leaveNotifyEmail}
                      onChange={(e) => setLeaveNotifyEmail(e.target.checked)}
                      className="w-4 h-4 accent-[#8B6F4E] rounded"
                    />
                    <Mail className="w-3.5 h-3.5 text-[#8B6F4E]" />
                    <span>ส่งอีเมลแจ้งการแก้ไขข้อมูลการลาไปยัง {selectedLeaveModalEmp.email}</span>
                  </label>
                )}

                {leaveModalError && (
                  <p className="text-xs text-[#B91C1C]">{leaveModalError}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  {editingLeave ? (
                    <button
                      type="button"
                      onClick={() => {
                        const target = editingLeave;
                        setShowLeaveModal(false);
                        onDeleteLeave(target);
                      }}
                      className="min-h-[44px] px-3.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>ลบใบลา</span>
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => setShowLeaveModal(false)}
                      className="min-h-[44px] px-4 rounded-xl border border-[#D7CBB9] text-sm font-medium text-[#5C4430]"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="submit"
                      className="min-h-[44px] px-5 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-sm font-medium"
                    >
                      บันทึกข้อมูลการลา
                    </button>
                  </div>
                </div>
              </>
            )}
          </form>
        </div>
      )}
    </div>
  );
};
