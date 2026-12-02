import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  FileImage,
  Lock,
  Mail,
  Send,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  Employee,
  HalfDayPeriod,
  LeaveDurationMode,
  LeaveRequest,
  LeaveType,
  StoreSettings,
} from '../types/app';
import {
  calculateLeaveMetrics,
  getLocalDateKey,
  verifyEmployeePin,
} from '../utils/geoAndTime';

interface LeaveRequestViewProps {
  settings: StoreSettings;
  leaves: LeaveRequest[];
  isGoogleConnected: boolean;
  onSubmitLeave: (payload: {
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
  }) => Promise<void>;
  onViewPhoto: (url: string, title: string) => void;
}

const LEAVE_TYPES: LeaveType[] = ['ลากิจ', 'ลาป่วย', 'ลาพักร้อน'];

export const LeaveRequestView: React.FC<LeaveRequestViewProps> = ({
  settings,
  leaves,
  isGoogleConnected,
  onSubmitLeave,
  onViewPhoto,
}) => {
  // Strictly isolated per-screen PIN verification: each employee must enter their own PIN
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [verifiedEmployeeId, setVerifiedEmployeeId] = useState<string | null>(null);
  const [pinError, setPinError] = useState('');

  const today = getLocalDateKey();
  const [leaveType, setLeaveType] = useState<LeaveType>('ลากิจ');
  const [durationMode, setDurationMode] = useState<LeaveDurationMode>('full_day');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [halfDayPeriod, setHalfDayPeriod] = useState<HalfDayPeriod>('morning');
  const [hourlyStart, setHourlyStart] = useState('13:00');
  const [hourlyEnd, setHourlyEnd] = useState('15:30');
  const [reason, setReason] = useState('');
  const [evidenceDataUrl, setEvidenceDataUrl] = useState('');
  const [evidenceBlob, setEvidenceBlob] = useState<Blob | null>(null);
  const [notifyByEmail, setNotifyByEmail] = useState(true);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [lastSubmittedNotice, setLastSubmittedNotice] = useState<{
    employeeName: string;
    leaveType: LeaveType;
    durationModeLabel: string;
    dateRangeLabel: string;
    timeRangeLabel: string;
    amountLabel: string;
    reason: string;
  } | null>(null);

  const activeEmployees = useMemo(
    () => settings.employees.filter((e) => e.active),
    [settings.employees]
  );

  const selectedEmployee = useMemo(
    () => activeEmployees.find((e) => e.id === selectedEmployeeId) || null,
    [activeEmployees, selectedEmployeeId]
  );

  const isPinVerified =
    selectedEmployee !== null && verifiedEmployeeId === selectedEmployee.id;

  const handlePinChange = async (value: string) => {
    const cleaned = value.replace(/\D/g, '').slice(0, 4);
    setPinInput(cleaned);
    setPinError('');
    if (cleaned.length === 4 && selectedEmployee) {
      const ok = await verifyEmployeePin(selectedEmployee, cleaned);
      if (ok) {
        setVerifiedEmployeeId(selectedEmployee.id);
      } else {
        setVerifiedEmployeeId(null);
        setPinError('รหัส PIN 4 หลักไม่ถูกต้อง กรุณากรอกรหัสของตัวเองเท่านั้น');
      }
    } else {
      setVerifiedEmployeeId(null);
    }
  };

  const handleLockEmployee = () => {
    setPinInput('');
    setVerifiedEmployeeId(null);
    setPinError('');
  };

  const leaveMetrics = useMemo(
    () =>
      calculateLeaveMetrics({
        mode: durationMode,
        startDate,
        endDate: durationMode === 'full_day' ? endDate : startDate,
        halfDayPeriod,
        hourlyStart,
        hourlyEnd,
        workStartTime: settings.workStartTime,
        workEndTime: settings.workEndTime,
      }),
    [
      durationMode,
      startDate,
      endDate,
      halfDayPeriod,
      hourlyStart,
      hourlyEnd,
      settings.workStartTime,
      settings.workEndTime,
    ]
  );

  const handleEvidenceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 640;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, width, height);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.68);
        setEvidenceDataUrl(compressedUrl);
        canvas.toBlob(
          (blob) => {
            if (blob) setEvidenceBlob(blob);
          },
          'image/jpeg',
          0.68
        );
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const myLeaves = useMemo(() => {
    if (!selectedEmployee || !isPinVerified) return [];
    return leaves
      .filter((l) => l.employeeId === selectedEmployee.id)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }, [leaves, selectedEmployee, isPinVerified]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!selectedEmployee || !isPinVerified || !(await verifyEmployeePin(selectedEmployee, pinInput))) {
      setFormError('กรุณาเลือกชื่อและกรอกรหัส PIN 4 หลักของตัวเองให้ถูกต้องก่อนแจ้งลางาน');
      return;
    }
    if (!leaveMetrics.isValid) {
      setFormError(leaveMetrics.error || 'กรุณาตรวจสอบช่วงเวลาการลา');
      return;
    }
    if (!reason.trim()) {
      setFormError('กรุณากรอกเหตุผลการลา');
      return;
    }

    setSubmitting(true);
    try {
      const submittedReason = reason.trim();
      const submittedName = selectedEmployee.name;
      await onSubmitLeave({
        employee: selectedEmployee,
        leaveType,
        durationMode,
        durationModeLabel: leaveMetrics.durationModeLabel,
        startDate,
        endDate: durationMode === 'full_day' ? endDate : startDate,
        dateRangeLabel: leaveMetrics.dateRangeLabel,
        timeRangeLabel: leaveMetrics.timeRangeLabel,
        amountLabel: leaveMetrics.amountLabel,
        amountHours: leaveMetrics.amountHours,
        amountDays: leaveMetrics.amountDays,
        reason: submittedReason,
        evidenceDataUrl,
        evidenceBlob,
        notifyByEmail: notifyByEmail && isGoogleConnected && Boolean(settings.ownerEmail),
      });
      if (!isGoogleConnected) {
        setLastSubmittedNotice({
          employeeName: submittedName,
          leaveType,
          durationModeLabel: leaveMetrics.durationModeLabel,
          dateRangeLabel: leaveMetrics.dateRangeLabel,
          timeRangeLabel: leaveMetrics.timeRangeLabel,
          amountLabel: leaveMetrics.amountLabel,
          reason: submittedReason,
        });
        setCopiedNotice(false);
      } else {
        setLastSubmittedNotice(null);
      }
      setReason('');
      setEvidenceDataUrl('');
      setEvidenceBlob(null);
      // Require re-entering own PIN for the next leave submission
      setPinInput('');
      setVerifiedEmployeeId(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Leave Application Form */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-7 bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-5"
      >
        <div>
          <h2 className="text-lg font-semibold text-[#2C221A]">แบบฟอร์มแจ้งลางาน</h2>
          <p className="text-xs text-[#756556] mt-0.5">
            ต้องกรอกรหัส PIN 4 หลักของตัวเองทุกครั้งเพื่อยืนยันการแจ้งลางาน
          </p>
        </div>

        {/* Employee + Own PIN */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-[#F3ECE2]">
          <div>
            <label htmlFor="leave-employee" className="block text-sm font-medium text-[#5C4430] mb-1.5">
              ชื่อพนักงาน
            </label>
            <select
              id="leave-employee"
              value={selectedEmployeeId}
              onChange={(e) => {
                setSelectedEmployeeId(e.target.value);
                setPinInput('');
                setVerifiedEmployeeId(null);
                setPinError('');
              }}
              className="w-full h-12 px-3.5 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A] focus:outline-none focus:border-[#8B6F4E] focus:bg-white"
            >
              <option value="">-- เลือกชื่อพนักงาน --</option>
              {activeEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="leave-pin" className="block text-sm font-medium text-[#5C4430] mb-1.5">
              รหัส PIN 4 หลักของตัวเอง
            </label>
            <input
              id="leave-pin"
              type="password"
              inputMode="numeric"
              maxLength={4}
              disabled={!selectedEmployee}
              value={pinInput}
              onChange={(e) => handlePinChange(e.target.value)}
              placeholder="••••"
              className="w-full h-12 px-4 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-center font-mono-tabular text-lg tracking-[0.35em] text-[#2C221A] focus:outline-none focus:border-[#8B6F4E] focus:bg-white disabled:opacity-50"
            />
            {pinError && <p className="text-xs text-[#B91C1C] mt-1">{pinError}</p>}
          </div>
        </div>

        {isPinVerified && selectedEmployee && (
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl px-3.5 py-2.5">
            <span className="inline-flex items-center gap-2">
              <UserCheck className="w-4 h-4" />
              <span>ยืนยันรหัสส่วนตัวแล้ว: {selectedEmployee.name}</span>
            </span>
            <button
              type="button"
              onClick={handleLockEmployee}
              className="text-[#5C4430] hover:underline inline-flex items-center gap-1"
            >
              <Lock className="w-3 h-3" />
              <span>ล็อกรหัส</span>
            </button>
          </div>
        )}

        {/* Leave Type */}
        <div className="space-y-2">
          <span className="block text-sm font-medium text-[#5C4430]">ประเภทการลา</span>
          <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF]">
            {LEAVE_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setLeaveType(type)}
                className={`min-h-[42px] px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  leaveType === type
                    ? 'bg-[#8B6F4E] text-white shadow-xs'
                    : 'text-[#5C4430] hover:bg-[#F3ECE2]'
                }`}
              >
                {type}
              </button>
            ))}
          </div>
        </div>

        {/* Duration Mode */}
        <div className="space-y-2">
          <span className="block text-sm font-medium text-[#5C4430]">รูปแบบช่วงเวลาการลา</span>
          <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF]">
            {(
              [
                { id: 'full_day', label: 'ลาเต็มวัน' },
                { id: 'half_day', label: 'ลาครึ่งวัน' },
                { id: 'hourly', label: 'ลารายชั่วโมง' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setDurationMode(mode.id)}
                className={`min-h-[42px] px-2.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  durationMode === mode.id
                    ? 'bg-white text-[#2C221A] border border-[#D7CBB9] shadow-xs'
                    : 'text-[#756556] hover:text-[#2C221A]'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>

        {/* Dynamic Date & Time Pickers */}
        {durationMode === 'full_day' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="leave-start" className="block text-xs font-medium text-[#5C4430] mb-1.5">
                วันที่เริ่มต้น
              </label>
              <input
                id="leave-start"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (e.target.value > endDate) setEndDate(e.target.value);
                }}
                className="w-full h-11 px-3.5 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A] font-mono-tabular focus:outline-none focus:border-[#8B6F4E] focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="leave-end" className="block text-xs font-medium text-[#5C4430] mb-1.5">
                วันที่สิ้นสุด
              </label>
              <input
                id="leave-end"
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A] font-mono-tabular focus:outline-none focus:border-[#8B6F4E] focus:bg-white"
              />
            </div>
          </div>
        )}

        {durationMode === 'half_day' && (
          <div className="space-y-3">
            <div>
              <label htmlFor="leave-half-date" className="block text-xs font-medium text-[#5C4430] mb-1.5">
                วันที่ลา
              </label>
              <input
                id="leave-half-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A] font-mono-tabular focus:outline-none focus:border-[#8B6F4E] focus:bg-white"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setHalfDayPeriod('morning')}
                className={`min-h-[46px] px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-medium text-left transition-colors ${
                  halfDayPeriod === 'morning'
                    ? 'border-[#8B6F4E] bg-[#F5EFE6] text-[#2C221A]'
                    : 'border-[#E5DCCF] bg-white text-[#756556] hover:bg-[#FAF7F2]'
                }`}
              >
                ครึ่งวันเช้า (10:00 - 15:00)
              </button>
              <button
                type="button"
                onClick={() => setHalfDayPeriod('afternoon')}
                className={`min-h-[46px] px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-medium text-left transition-colors ${
                  halfDayPeriod === 'afternoon'
                    ? 'border-[#8B6F4E] bg-[#F5EFE6] text-[#2C221A]'
                    : 'border-[#E5DCCF] bg-white text-[#756556] hover:bg-[#FAF7F2]'
                }`}
              >
                ครึ่งวันบ่าย (15:00 - 20:00)
              </button>
            </div>
          </div>
        )}

        {durationMode === 'hourly' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="leave-hour-date" className="block text-xs font-medium text-[#5C4430] mb-1.5">
                วันที่ลา
              </label>
              <input
                id="leave-hour-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A] font-mono-tabular focus:outline-none focus:border-[#8B6F4E] focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="leave-hour-start" className="block text-xs font-medium text-[#5C4430] mb-1.5">
                เวลาเริ่ม
              </label>
              <input
                id="leave-hour-start"
                type="time"
                value={hourlyStart}
                onChange={(e) => setHourlyStart(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A] font-mono-tabular focus:outline-none focus:border-[#8B6F4E] focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="leave-hour-end" className="block text-xs font-medium text-[#5C4430] mb-1.5">
                เวลาสิ้นสุด
              </label>
              <input
                id="leave-hour-end"
                type="time"
                value={hourlyEnd}
                onChange={(e) => setHourlyEnd(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A] font-mono-tabular focus:outline-none focus:border-[#8B6F4E] focus:bg-white"
              />
            </div>
          </div>
        )}

        {/* Calculated Summary */}
        <div className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] flex items-center justify-between text-xs">
          <span className="text-[#756556] inline-flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[#8B6F4E]" />
            <span>ยอดที่คำนวณอัตโนมัติ:</span>
          </span>
          <span className="font-semibold text-[#2C221A] font-mono-tabular">
            {leaveMetrics.isValid ? leaveMetrics.amountLabel : leaveMetrics.error}
          </span>
        </div>

        {/* Reason */}
        <div>
          <label htmlFor="leave-reason" className="block text-sm font-medium text-[#5C4430] mb-1.5">
            เหตุผลการลา
          </label>
          <textarea
            id="leave-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="ระบุรายละเอียดหรือเหตุผลการลา..."
            className="w-full p-3.5 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A] focus:outline-none focus:border-[#8B6F4E] focus:bg-white transition-colors"
          />
        </div>

        {/* Optional Evidence Image */}
        <div className="space-y-2">
          <span className="block text-sm font-medium text-[#5C4430]">
            แนบรูปถ่ายหลักฐาน (เช่น ใบรับรองแพทย์ — ไม่บังคับ)
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <label className="min-h-[42px] px-4 py-2 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-xs font-medium text-[#5C4430] inline-flex items-center gap-2 cursor-pointer transition-colors">
              <FileImage className="w-4 h-4 text-[#8B6F4E]" />
              <span>{evidenceDataUrl ? 'เปลี่ยนรูปหลักฐาน' : 'เลือกรูปภาพหลักฐาน'}</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleEvidenceFile}
                className="hidden"
              />
            </label>
            {evidenceDataUrl && (
              <>
                <button
                  type="button"
                  onClick={() => onViewPhoto(evidenceDataUrl, 'หลักฐานประกอบการลา')}
                  className="min-h-[42px] px-3 py-2 rounded-xl border border-[#E5DCCF] bg-white text-xs text-[#8B6F4E] inline-flex items-center gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>ดูตัวอย่างรูป</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEvidenceDataUrl('');
                    setEvidenceBlob(null);
                  }}
                  className="min-h-[42px] px-3 py-2 rounded-xl text-xs text-[#B91C1C] hover:bg-[#FEF2F2] inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>ลบรูป</span>
                </button>
              </>
            )}
          </div>
        </div>

        {isGoogleConnected && settings.ownerEmail && (
          <label className="flex items-center gap-2.5 text-xs text-[#5C4430] cursor-pointer">
            <input
              type="checkbox"
              checked={notifyByEmail}
              onChange={(e) => setNotifyByEmail(e.target.checked)}
              className="w-4 h-4 accent-[#8B6F4E] rounded"
            />
            <Mail className="w-3.5 h-3.5 text-[#8B6F4E]" />
            <span>ส่งอีเมลแจ้งเจ้าของร้าน ({settings.ownerEmail}) ผ่าน Gmail</span>
          </label>
        )}

        {formError && (
          <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-3">
            {formError}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || !isPinVerified}
          className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:bg-[#E5DCCF] disabled:text-[#8E7F70] disabled:cursor-not-allowed transition-colors"
        >
          <Send className="w-4 h-4" />
          <span>{submitting ? 'กำลังส่งคำขอ...' : 'ส่งคำขอแจ้งลางาน'}</span>
        </button>

        {lastSubmittedNotice && (
          <div className="p-4 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] space-y-3 text-xs text-[#166534]">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#15803D]" />
              <div className="space-y-1">
                <p className="font-semibold">
                  ส่งคำขอ{lastSubmittedNotice.leaveType}ของ {lastSubmittedNotice.employeeName} เข้าแดชบอร์ดเจ้าของร้านแล้ว
                </p>
                <p className="text-[#15803D]/90 leading-relaxed">
                  เนื่องจากเครื่องพนักงานไม่ได้เชื่อมต่อบัญชี Gmail ของเจ้าของร้าน ระบบจึงบันทึกคำขอเข้าแดชบอร์ดแบบ Real-time ทันที (หากต้องการส่งแจ้งเตือนเจ้าของร้านเพิ่มเติม กดด้านล่างได้เลย):
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const text = [
                    `[แจ้งขอลางาน · สระเพลิน]`,
                    `พนักงาน: ${lastSubmittedNotice.employeeName}`,
                    `ประเภท: ${lastSubmittedNotice.leaveType} (${lastSubmittedNotice.durationModeLabel})`,
                    `วันที่: ${lastSubmittedNotice.dateRangeLabel} (${lastSubmittedNotice.timeRangeLabel})`,
                    `จำนวน: ${lastSubmittedNotice.amountLabel}`,
                    `เหตุผล: ${lastSubmittedNotice.reason}`,
                    `กรุณาตรวจสอบและอนุมัติในแดชบอร์ดร้านครับ/ค่ะ`,
                  ].join('\n');
                  await navigator.clipboard.writeText(text);
                  setCopiedNotice(true);
                  setTimeout(() => setCopiedNotice(false), 2500);
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white border border-[#BBF7D0] text-[#166534] font-medium inline-flex items-center gap-1.5 hover:bg-[#DCFCE7]"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copiedNotice ? 'คัดลอกข้อความแล้ว' : 'คัดลอกข้อความส่ง LINE เจ้าของร้าน'}</span>
              </button>
              <a
                href={`mailto:${encodeURIComponent(settings.ownerEmail || 'sa.ploen2026@gmail.com')}?subject=${encodeURIComponent(
                  `[สระเพลิน] คำขอ${lastSubmittedNotice.leaveType}จาก ${lastSubmittedNotice.employeeName}`
                )}&body=${encodeURIComponent(
                  [
                    `เรียนเจ้าของร้านสระเพลิน`,
                    ``,
                    `พนักงาน: ${lastSubmittedNotice.employeeName}`,
                    `ประเภท: ${lastSubmittedNotice.leaveType} (${lastSubmittedNotice.durationModeLabel})`,
                    `วันที่: ${lastSubmittedNotice.dateRangeLabel} (${lastSubmittedNotice.timeRangeLabel})`,
                    `จำนวน: ${lastSubmittedNotice.amountLabel}`,
                    `เหตุผล: ${lastSubmittedNotice.reason}`,
                    ``,
                    `กรุณาเข้าตรวจสอบและอนุมัติในแดชบอร์ดร้านสระเพลิน`,
                  ].join('\n')
                )}`}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#15803D] text-white font-medium inline-flex items-center gap-1.5 hover:bg-[#166534]"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>ส่งผ่านแอปอีเมลในมือถือ</span>
              </a>
            </div>
          </div>
        )}
      </form>

      {/* Right: Employee Leave History */}
      <section className="lg:col-span-5 bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#2C221A]">ประวัติการลาของฉัน</h2>
            <p className="text-xs text-[#756556] mt-0.5">
              แสดงเฉพาะรายการของพนักงานที่กรอกรหัส PIN ยืนยันแล้ว
            </p>
          </div>
          <CalendarDays className="w-5 h-5 text-[#8B6F4E]" />
        </div>

        {!isPinVerified || !selectedEmployee ? (
          <div className="p-6 rounded-xl bg-[#FAF7F2] border border-dashed border-[#D7CBB9] text-center space-y-2">
            <p className="text-sm font-medium text-[#2C221A]">กรุณายืนยันรหัส PIN 4 หลักของตัวเอง</p>
            <p className="text-xs text-[#756556]">
              เลือกชื่อและกรอกรหัส PIN ด้านซ้ายเพื่อแจ้งลางานและดูสถานะคำขอของคุณ
            </p>
          </div>
        ) : myLeaves.length === 0 ? (
          <div className="p-6 rounded-xl bg-[#FAF7F2] border border-dashed border-[#D7CBB9] text-center">
            <p className="text-sm font-medium text-[#2C221A]">ยังไม่มีประวัติคำขอลา</p>
            <p className="text-xs text-[#756556] mt-1">
              เมื่อคุณส่งคำขอแจ้งลางาน รายการและสถานะการอนุมัติจะแสดงที่นี่
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#F3ECE2] border border-[#E5DCCF] rounded-xl overflow-hidden">
            {myLeaves.map((lv) => (
              <div key={lv.id} className="p-4 bg-white space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#2C221A]">
                      {lv.leaveType} · {lv.durationModeLabel}
                    </div>
                    <div className="text-xs text-[#756556] mt-0.5">
                      {lv.dateRangeLabel} · {lv.timeRangeLabel}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold whitespace-nowrap ${
                      lv.status === 'อนุมัติแล้ว'
                        ? 'text-[#15803D]'
                        : lv.status === 'ไม่อนุมัติ'
                          ? 'text-[#B91C1C]'
                          : 'text-[#B45309]'
                    }`}
                  >
                    {lv.status === 'อนุมัติแล้ว' && (
                      <CheckCircle2 className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
                    )}
                    {lv.status}
                  </span>
                </div>

                <div className="text-xs text-[#5C4430]">
                  จำนวน: <span className="font-mono-tabular font-medium">{lv.amountLabel}</span> ·
                  เหตุผล: {lv.reason}
                </div>

                {lv.reviewerNote && (
                  <div className="text-xs text-[#756556]">หมายเหตุเจ้าของร้าน: {lv.reviewerNote}</div>
                )}

                <div className="flex items-center justify-between text-[11px] text-[#8E7F70] pt-1">
                  <span className="font-mono-tabular">ส่งเมื่อ {lv.submittedAt}</span>
                  {lv.evidenceUrl && (
                    <button
                      type="button"
                      onClick={() => onViewPhoto(lv.evidenceUrl, `หลักฐานการลา - ${lv.employeeName}`)}
                      className="text-[#8B6F4E] hover:underline inline-flex items-center gap-1 font-medium"
                    >
                      <Eye className="w-3 h-3" />
                      <span>ดูหลักฐาน</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
