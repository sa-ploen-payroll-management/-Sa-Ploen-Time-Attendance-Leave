import React, { useMemo, useState } from 'react';
import { CalendarDays, Eye, History, Lock, UserCheck } from 'lucide-react';
import { AttendanceRecord, LeaveRequest, StoreSettings } from '../types/app';
import {
  formatHoursLabel,
  formatThaiDateFromKey,
  getLocalMonthKey,
  verifyEmployeePin,
} from '../utils/geoAndTime';

interface MyHistoryViewProps {
  settings: StoreSettings;
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  onViewPhoto: (url: string, title: string) => void;
}

export const MyHistoryView: React.FC<MyHistoryViewProps> = ({
  settings,
  attendance,
  leaves,
  onViewPhoto,
}) => {
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [verifiedEmployeeId, setVerifiedEmployeeId] = useState<string | null>(null);
  const [pinError, setPinError] = useState('');
  const [monthFilter, setMonthFilter] = useState(() => getLocalMonthKey());
  const [showAllMonths, setShowAllMonths] = useState(false);

  const activeEmployees = useMemo(
    () => settings.employees.filter((e) => e.active),
    [settings.employees]
  );

  const selectedEmployee = useMemo(
    () => activeEmployees.find((e) => e.id === selectedEmployeeId) || null,
    [activeEmployees, selectedEmployeeId]
  );

  const isVerified =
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
        setPinError('รหัส PIN 4 หลักไม่ถูกต้อง กรุณากรอกรหัสของตัวเอง');
      }
    } else {
      setVerifiedEmployeeId(null);
    }
  };

  const handleLock = () => {
    setPinInput('');
    setVerifiedEmployeeId(null);
    setPinError('');
  };

  const myAttendance = useMemo(() => {
    if (!selectedEmployee || !isVerified) return [];
    return attendance
      .filter((r) => {
        if (r.employeeId !== selectedEmployee.id) return false;
        if (!showAllMonths && !r.date.startsWith(monthFilter)) return false;
        return true;
      })
      .sort((a, b) => `${b.date}${b.checkInTime}`.localeCompare(`${a.date}${a.checkInTime}`));
  }, [attendance, selectedEmployee, isVerified, showAllMonths, monthFilter]);

  const myLeaves = useMemo(() => {
    if (!selectedEmployee || !isVerified) return [];
    return leaves
      .filter((l) => {
        if (l.employeeId !== selectedEmployee.id) return false;
        const d = l.startDate || l.submittedAt.slice(0, 10);
        if (!showAllMonths && !d.startsWith(monthFilter) && !l.submittedAt.startsWith(monthFilter)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }, [leaves, selectedEmployee, isVerified, showAllMonths, monthFilter]);

  const summary = useMemo(() => {
    let normalDays = 0;
    let lateCount = 0;
    let lateMinutes = 0;
    let absentCount = 0;
    let totalHours = 0;
    for (const r of myAttendance) {
      if (r.recordType === 'absent') {
        absentCount += 1;
      } else {
        if (r.lateMinutes > 0) {
          lateCount += 1;
          lateMinutes += r.lateMinutes;
        } else {
          normalDays += 1;
        }
        if (r.totalHours !== null) totalHours += r.totalHours;
      }
    }
    const approvedLeaveDays = myLeaves
      .filter((l) => l.status === 'อนุมัติแล้ว')
      .reduce((acc, cur) => acc + cur.amountDays, 0);

    return {
      normalDays,
      lateCount,
      lateMinutes,
      absentCount,
      totalHours: Math.round(totalHours * 100) / 100,
      approvedLeaveDays: Math.round(approvedLeaveDays * 100) / 100,
    };
  }, [myAttendance, myLeaves]);

  return (
    <div className="space-y-6">
      {/* PIN Gate Card */}
      <section className="bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#F5EFE6] text-[#8B6F4E] flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#2C221A]">
                ประวัติขาด / ลา / มาสายของฉัน
              </h2>
              <p className="text-xs text-[#756556] mt-0.5">
                เลือกชื่อและกรอกรหัส PIN 4 หลักของตัวเองเพื่อเข้าดูประวัติส่วนตัว
              </p>
            </div>
          </div>

          {isVerified && (
            <button
              type="button"
              onClick={handleLock}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D7CBB9] text-xs font-medium text-[#5C4430] hover:bg-[#FAF7F2] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>ล็อก / เปลี่ยนพนักงาน</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="hist-employee" className="block text-sm font-medium text-[#5C4430] mb-1.5">
              ชื่อพนักงาน
            </label>
            <select
              id="hist-employee"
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
            <label htmlFor="hist-pin" className="block text-sm font-medium text-[#5C4430] mb-1.5">
              รหัส PIN 4 หลักของตัวเอง
            </label>
            <input
              id="hist-pin"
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

        {isVerified && selectedEmployee && (
          <div className="pt-3 border-t border-[#F3ECE2] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D]">
              <UserCheck className="w-4 h-4" />
              <span>กำลังดูประวัติของ: {selectedEmployee.name}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#5C4430] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showAllMonths}
                  onChange={(e) => setShowAllMonths(e.target.checked)}
                  className="w-4 h-4 accent-[#8B6F4E]"
                />
                <span>ดูทั้งหมด</span>
              </label>
              {!showAllMonths && (
                <input
                  type="month"
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(e.target.value)}
                  className="h-9 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-xs font-mono-tabular text-[#2C221A]"
                />
              )}
            </div>
          </div>
        )}
      </section>

      {isVerified && selectedEmployee && (
        <>
          {/* Personal Summary Metrics */}
          <section className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            <div className="bg-white border border-[#E5DCCF] rounded-2xl p-4">
              <p className="text-xs text-[#756556]">เข้างานปกติ</p>
              <p className="text-2xl font-semibold text-[#15803D] font-mono-tabular mt-1">
                {summary.normalDays} <span className="text-xs font-normal text-[#756556]">วัน</span>
              </p>
            </div>
            <div className="bg-white border border-[#E5DCCF] rounded-2xl p-4">
              <p className="text-xs text-[#756556]">มาสาย</p>
              <p className="text-2xl font-semibold text-[#B45309] font-mono-tabular mt-1">
                {summary.lateCount} <span className="text-xs font-normal text-[#756556]">ครั้ง</span>
              </p>
              <p className="text-[11px] text-[#756556] font-mono-tabular mt-0.5">
                รวม {summary.lateMinutes} นาที
              </p>
            </div>
            <div className="bg-white border border-[#E5DCCF] rounded-2xl p-4">
              <p className="text-xs text-[#756556]">ขาดงาน</p>
              <p className="text-2xl font-semibold text-[#B91C1C] font-mono-tabular mt-1">
                {summary.absentCount} <span className="text-xs font-normal text-[#756556]">วัน</span>
              </p>
            </div>
            <div className="bg-white border border-[#E5DCCF] rounded-2xl p-4">
              <p className="text-xs text-[#756556]">วันลาที่อนุมัติ</p>
              <p className="text-2xl font-semibold text-[#8B6F4E] font-mono-tabular mt-1">
                {summary.approvedLeaveDays}{' '}
                <span className="text-xs font-normal text-[#756556]">วัน</span>
              </p>
            </div>
            <div className="col-span-2 lg:col-span-1 bg-white border border-[#E5DCCF] rounded-2xl p-4">
              <p className="text-xs text-[#756556]">ชั่วโมงทำงานรวม</p>
              <p className="text-2xl font-semibold text-[#2C221A] font-mono-tabular mt-1">
                {summary.totalHours.toFixed(1)}{' '}
                <span className="text-xs font-normal text-[#756556]">ชม.</span>
              </p>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Attendance History */}
            <section className="lg:col-span-7 bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-4">
              <h3 className="text-base font-semibold text-[#2C221A]">
                ประวัติลงเวลาเข้า-ออกงานและขาด/สาย ({myAttendance.length})
              </h3>
              {myAttendance.length === 0 ? (
                <div className="p-6 rounded-xl bg-[#FAF7F2] border border-dashed border-[#D7CBB9] text-center text-xs text-[#756556]">
                  ไม่พบประวัติลงเวลาในช่วงเวลาที่เลือก
                </div>
              ) : (
                <div className="divide-y divide-[#F3ECE2] border border-[#E5DCCF] rounded-xl overflow-hidden">
                  {myAttendance.map((rec) => (
                    <div
                      key={rec.id}
                      className="p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="font-semibold text-[#2C221A]">
                          {formatThaiDateFromKey(rec.date)}
                        </div>
                        <div className="text-[#756556] font-mono-tabular">
                          {rec.recordType === 'absent'
                            ? `ขาดงาน${rec.note ? ` (${rec.note})` : ''}`
                            : `เข้า ${rec.checkInTime} · ออก ${rec.checkOutTime || '-'} · รวม ${formatHoursLabel(rec.totalHours)}`}
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <span
                          className={`font-semibold ${
                            rec.recordType === 'absent'
                              ? 'text-[#B91C1C]'
                              : rec.lateMinutes > 0
                                ? 'text-[#B45309]'
                                : 'text-[#15803D]'
                          }`}
                        >
                          {rec.lateStatus}
                        </span>
                        {rec.checkInPhotoUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              onViewPhoto(
                                rec.checkInPhotoUrl,
                                `รูปเข้างาน ${rec.employeeName} (${rec.date})`
                              )
                            }
                            className="text-[#8B6F4E] hover:underline inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>รูปเข้า</span>
                          </button>
                        )}
                        {rec.checkOutPhotoUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              onViewPhoto(
                                rec.checkOutPhotoUrl,
                                `รูปออกงาน ${rec.employeeName} (${rec.date})`
                              )
                            }
                            className="text-[#8B6F4E] hover:underline inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>รูปออก</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Leave History */}
            <section className="lg:col-span-5 bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[#2C221A]">
                  ประวัติการแจ้งลา ({myLeaves.length})
                </h3>
                <CalendarDays className="w-4 h-4 text-[#8B6F4E]" />
              </div>
              {myLeaves.length === 0 ? (
                <div className="p-6 rounded-xl bg-[#FAF7F2] border border-dashed border-[#D7CBB9] text-center text-xs text-[#756556]">
                  ไม่พบประวัติการแจ้งลาในช่วงเวลาที่เลือก
                </div>
              ) : (
                <div className="divide-y divide-[#F3ECE2] border border-[#E5DCCF] rounded-xl overflow-hidden">
                  {myLeaves.map((lv) => (
                    <div key={lv.id} className="p-4 bg-white space-y-1.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-[#2C221A]">
                          {lv.leaveType} · {lv.durationModeLabel}
                        </span>
                        <span
                          className={`font-semibold whitespace-nowrap ${
                            lv.status === 'อนุมัติแล้ว'
                              ? 'text-[#15803D]'
                              : lv.status === 'ไม่อนุมัติ'
                                ? 'text-[#B91C1C]'
                                : 'text-[#B45309]'
                          }`}
                        >
                          {lv.status}
                        </span>
                      </div>
                      <div className="text-[#756556]">
                        {lv.dateRangeLabel} · {lv.timeRangeLabel} ({lv.amountLabel})
                      </div>
                      <div className="text-[#5C4430]">เหตุผล: {lv.reason}</div>
                      {lv.reviewerNote && (
                        <div className="text-[#756556]">หมายเหตุ: {lv.reviewerNote}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
