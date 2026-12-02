import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  History,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  AttendanceRecord,
  Employee,
  GeoPosition,
  StoreSettings,
} from '../types/app';
import {
  calculateLateStatus,
  calculateWorkingHours,
  formatHoursLabel,
  formatThaiDate,
  getLocalDateKey,
  getLocalTimeHHMM,
  getLocalTimeHHMMSS,
  haversineDistanceMeters,
  verifyEmployeePin,
} from '../utils/geoAndTime';
import { StoreMapView } from './StoreMapView';
import { LiveSelfieModal } from './LiveSelfieModal';

interface CheckInViewProps {
  settings: StoreSettings;
  attendance: AttendanceRecord[];
  onSubmitCheckIn: (payload: {
    employee: Employee;
    date: string;
    time: string;
    coords: string;
    distance: number;
    lateStatus: string;
    lateMinutes: number;
    photoDataUrl: string;
    photoBlob: Blob;
  }) => Promise<void>;
  onSubmitCheckOut: (payload: {
    existingRecord: AttendanceRecord;
    employee: Employee;
    time: string;
    coords: string;
    distance: number;
    totalHours: number;
    photoDataUrl: string;
    photoBlob: Blob;
  }) => Promise<void>;
  onOpenSettings: () => void;
  onOpenHistory: () => void;
  isOwnerMode?: boolean;
}

export const CheckInView: React.FC<CheckInViewProps> = ({
  settings,
  attendance,
  onSubmitCheckIn,
  onSubmitCheckOut,
  onOpenSettings,
  onOpenHistory,
  isOwnerMode = false,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [verifiedEmployeeId, setVerifiedEmployeeId] = useState<string | null>(null);
  const [pinError, setPinError] = useState('');

  const [geoPos, setGeoPos] = useState<GeoPosition | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(true);

  const [cameraMode, setCameraMode] = useState<'checkin' | 'checkout' | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const requestLocationOnce = () => {
    if (!navigator.geolocation) {
      setGeoError('อุปกรณ์นี้ไม่รองรับการระบุตำแหน่ง GPS');
      setGeoLoading(false);
      return;
    }
    setGeoLoading(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoPos({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp,
        });
        setGeoLoading(false);
      },
      (err) => {
        setGeoError(
          err.code === 1
            ? 'กรุณาอนุญาตการเข้าถึงตำแหน่ง GPS เพื่อตรวจสอบระยะห่างจากร้าน'
            : 'ไม่สามารถจับสัญญาณ GPS ได้ กรุณาลองใหม่อีกครั้ง'
        );
        setGeoLoading(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  useEffect(() => {
    if (!navigator.geolocation) {
      setGeoError('อุปกรณ์นี้ไม่รองรับการระบุตำแหน่ง GPS');
      setGeoLoading(false);
      return;
    }
    requestLocationOnce();
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGeoPos({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp,
        });
        setGeoError(null);
        setGeoLoading(false);
      },
      () => {
        // Keep manual error state if initial fetch failed
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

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
        setPinError('');
      } else {
        setVerifiedEmployeeId(null);
        setPinError('รหัส PIN 4 หลักไม่ถูกต้อง');
      }
    } else {
      setVerifiedEmployeeId(null);
    }
  };

  const distanceMeters = useMemo(() => {
    if (
      geoPos === null ||
      settings.storeLat === null ||
      settings.storeLng === null
    ) {
      return null;
    }
    return haversineDistanceMeters(
      geoPos.lat,
      geoPos.lng,
      settings.storeLat,
      settings.storeLng
    );
  }, [geoPos, settings.storeLat, settings.storeLng]);

  const isWithinRadius =
    distanceMeters !== null && distanceMeters <= settings.radiusMeters;

  const todayKey = getLocalDateKey(now);
  const todayRecord = useMemo(() => {
    if (!selectedEmployee || !isPinVerified) return null;
    return (
      attendance.find(
        (r) =>
          r.date === todayKey &&
          r.employeeId === selectedEmployee.id &&
          r.recordType === 'work'
      ) || null
    );
  }, [attendance, todayKey, selectedEmployee, isPinVerified]);

  const todayAbsent = useMemo(() => {
    if (!selectedEmployee || !isPinVerified) return null;
    return (
      attendance.find(
        (r) =>
          r.date === todayKey &&
          r.employeeId === selectedEmployee.id &&
          r.recordType === 'absent'
      ) || null
    );
  }, [attendance, todayKey, selectedEmployee, isPinVerified]);

  const canCheckIn =
    isPinVerified &&
    isWithinRadius &&
    geoPos !== null &&
    !todayRecord &&
    !todayAbsent;

  const canCheckOut =
    isPinVerified &&
    isWithinRadius &&
    geoPos !== null &&
    Boolean(todayRecord) &&
    !todayRecord?.checkOutTime;

  const currentLatePreview = useMemo(() => {
    const hhmm = getLocalTimeHHMM(now);
    return calculateLateStatus(hhmm, settings.workStartTime, settings.lateAfterTime);
  }, [now, settings.workStartTime, settings.lateAfterTime]);

  const handleSelfieConfirmed = async (captured: { dataUrl: string; blob: Blob }) => {
    if (!selectedEmployee || !geoPos || distanceMeters === null) return;
    const coords = `${geoPos.lat.toFixed(6)}, ${geoPos.lng.toFixed(6)}`;

    if (cameraMode === 'checkin') {
      const timeFull = getLocalTimeHHMMSS(new Date());
      const timeShort = timeFull.slice(0, 5);
      const late = calculateLateStatus(
        timeShort,
        settings.workStartTime,
        settings.lateAfterTime
      );
      setCameraMode(null);
      await onSubmitCheckIn({
        employee: selectedEmployee,
        date: getLocalDateKey(new Date()),
        time: timeFull,
        coords,
        distance: Math.round(distanceMeters),
        lateStatus: late.statusLabel,
        lateMinutes: late.lateMinutes,
        photoDataUrl: captured.dataUrl,
        photoBlob: captured.blob,
      });
      setPinInput('');
      setVerifiedEmployeeId(null);
    } else if (cameraMode === 'checkout' && todayRecord) {
      const timeFull = getLocalTimeHHMMSS(new Date());
      const totalHours = calculateWorkingHours(todayRecord.checkInTime, timeFull);
      setCameraMode(null);
      await onSubmitCheckOut({
        existingRecord: todayRecord,
        employee: selectedEmployee,
        time: timeFull,
        coords,
        distance: Math.round(distanceMeters),
        totalHours,
        photoDataUrl: captured.dataUrl,
        photoBlob: captured.blob,
      });
      setPinInput('');
      setVerifiedEmployeeId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Primary Column: Centered Clock & Opening Hours, Employee PIN, Check-In/Out */}
        <div className="lg:col-span-7 space-y-5">
          {/* Centered Clock + Operating Hours Card (no side image) */}
          <section className="bg-white border border-[#E5DCCF] rounded-2xl p-6 sm:p-8 text-center flex flex-col items-center justify-center gap-3">
            <p className="text-xs sm:text-sm font-medium text-[#8B6F4E]">
              เวลาทำการ {settings.workStartTime} - {settings.workEndTime} น. · สายตั้งแต่{' '}
              {settings.lateAfterTime} น.
            </p>
            <div className="font-mono-tabular text-4xl sm:text-5xl font-semibold tracking-tight text-[#2C221A]">
              {getLocalTimeHHMMSS(now)}
            </div>
            <p className="text-sm text-[#756556]">{formatThaiDate(now)}</p>

            <div className="w-full pt-3 mt-1 border-t border-[#F3ECE2] flex items-center justify-center gap-2 text-xs text-[#756556]">
              <Clock className="w-4 h-4 text-[#8B6F4E] shrink-0" />
              <span>
                สถานะเวลาปัจจุบันหากเข้างานตอนนี้:{' '}
                <strong
                  className={
                    currentLatePreview.lateMinutes > 0
                      ? 'text-[#B45309] font-semibold'
                      : 'text-[#15803D] font-semibold'
                  }
                >
                  {currentLatePreview.statusLabel}
                </strong>
              </span>
            </div>
          </section>

          {/* Employee Selection & 4-digit PIN */}
          <section className="bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[#2C221A]">ยืนยันตัวตนพนักงาน</h2>
                <p className="text-xs text-[#756556] mt-0.5">
                  เลือกชื่อและกรอกรหัส PIN 4 หลักของตัวเองเพื่อลงเวลาเข้า-ออกงาน
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenHistory}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-xs font-medium text-[#5C4430] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <History className="w-3.5 h-3.5" />
                <span>เช็คประวัติขาด/ลา/มาสาย</span>
              </button>
            </div>

            {activeEmployees.length === 0 ? (
              <div className="p-5 rounded-xl bg-[#FAF7F2] border border-dashed border-[#D7CBB9] text-center space-y-3">
                <p className="text-sm font-medium text-[#2C221A]">
                  ยังไม่มีรายชื่อพนักงานในระบบ
                </p>
                <p className="text-xs text-[#756556]">
                  กรุณาให้เจ้าของร้านปลดล็อกโหมดเจ้าของร้านเพื่อเพิ่มรายชื่อพนักงานและตั้งรหัส PIN 4 หลัก
                </p>
                {isOwnerMode && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-xs font-medium transition-colors"
                  >
                    ไปที่หน้าตั้งค่าเพิ่มพนักงาน
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="employee-select"
                    className="block text-sm font-medium text-[#5C4430] mb-1.5"
                  >
                    ชื่อพนักงาน
                  </label>
                  <select
                    id="employee-select"
                    value={selectedEmployeeId}
                    onChange={(e) => {
                      setSelectedEmployeeId(e.target.value);
                      setPinInput('');
                      setVerifiedEmployeeId(null);
                      setPinError('');
                    }}
                    className="w-full h-12 px-3.5 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A] focus:outline-none focus:border-[#8B6F4E] focus:bg-white transition-colors"
                  >
                    <option value="">-- เลือกชื่อพนักงาน --</option>
                    {activeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} {emp.role ? `(${emp.role})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="employee-pin"
                    className="block text-sm font-medium text-[#5C4430] mb-1.5"
                  >
                    รหัส PIN 4 หลัก
                  </label>
                  <input
                    id="employee-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    disabled={!selectedEmployee}
                    value={pinInput}
                    onChange={(e) => handlePinChange(e.target.value)}
                    placeholder="••••"
                    className="w-full h-12 px-4 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-center font-mono-tabular text-lg tracking-[0.35em] text-[#2C221A] focus:outline-none focus:border-[#8B6F4E] focus:bg-white disabled:opacity-50 transition-colors"
                  />
                  {pinError && <p className="text-xs text-[#B91C1C] mt-1">{pinError}</p>}
                </div>
              </div>
            )}

            {isPinVerified && selectedEmployee && (
              <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <UserCheck className="w-5 h-5 text-[#15803D] shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-[#2C221A]">
                      ยืนยันตัวตนแล้ว: {selectedEmployee.name}
                    </p>
                    <p className="text-xs text-[#756556]">
                      {todayAbsent
                        ? 'สถานะวันนี้: บันทึกขาดงาน'
                        : todayRecord
                          ? todayRecord.checkOutTime
                            ? `เข้า ${todayRecord.checkInTime} · ออก ${todayRecord.checkOutTime} · รวม ${formatHoursLabel(todayRecord.totalHours)}`
                            : `เข้างานแล้วเมื่อ ${todayRecord.checkInTime} (${todayRecord.lateStatus}) · สามารถกดออกงานได้เมื่อเลิกงาน`
                          : 'สถานะวันนี้: ยังไม่ได้ลงเวลาเข้างาน'}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={!canCheckIn}
                onClick={() => setCameraMode('checkin')}
                className="min-h-[52px] px-5 py-3 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-sm font-semibold flex items-center justify-center gap-2.5 disabled:bg-[#E5DCCF] disabled:text-[#8E7F70] disabled:cursor-not-allowed transition-colors"
              >
                <LogIn className="w-4 h-4" />
                <span>เข้างาน (Check-in)</span>
              </button>

              <button
                type="button"
                disabled={!canCheckOut}
                onClick={() => setCameraMode('checkout')}
                className="min-h-[52px] px-5 py-3 rounded-xl border border-[#8B6F4E] bg-white hover:bg-[#FAF7F2] text-[#5C4430] text-sm font-semibold flex items-center justify-center gap-2.5 disabled:border-[#E5DCCF] disabled:bg-[#FAF7F2] disabled:text-[#A89A8B] disabled:cursor-not-allowed transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>ออกงาน (Check-out)</span>
              </button>
            </div>

            {!isWithinRadius && settings.storeLat !== null && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  ปุ่มลงเวลาถูกปิดใช้งานชั่วคราว เนื่องจากคุณอยู่นอกรัศมี {settings.radiusMeters} เมตรของร้าน
                  กรุณาเข้าใกล้พื้นที่ร้านและกดอัปเดตพิกัด GPS
                </span>
              </div>
            )}
          </section>
        </div>

        {/* Secondary Column: GPS Geofencing & Live Map */}
        <div className="lg:col-span-5 space-y-5">
          <section className="bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#8B6F4E]" />
                <h2 className="text-base font-semibold text-[#2C221A]">
                  ตรวจสอบพิกัดร้าน (Geofencing)
                </h2>
              </div>
              <button
                type="button"
                onClick={requestLocationOnce}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] hover:bg-[#F3ECE2] text-xs font-medium text-[#5C4430] inline-flex items-center gap-1.5 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${geoLoading ? 'animate-spin' : ''}`} />
                <span>รีเฟรช GPS</span>
              </button>
            </div>

            {/* Distance Status Banner */}
            <div
              className={`p-4 rounded-xl border text-sm flex items-start gap-3 ${
                geoError
                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                  : isWithinRadius
                    ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                    : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              }`}
            >
              {isWithinRadius ? (
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-[#15803D]" />
              ) : (
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-[#B91C1C]" />
              )}

              <div className="space-y-1 min-w-0">
                <p className="font-semibold">
                  {geoError
                    ? 'ไม่พบสัญญาณ GPS'
                    : distanceMeters === null
                      ? 'กำลังค้นหาตำแหน่งปัจจุบัน...'
                      : isWithinRadius
                        ? `ห่างจากร้าน ${Math.round(distanceMeters)} เมตร - อยู่ในพื้นที่ร้าน`
                        : `อยู่นอกพื้นที่ร้าน ห่าง ${Math.round(distanceMeters)} เมตร`}
                </p>
                <p className="text-xs opacity-85 font-mono-tabular">
                  {geoError
                    ? geoError
                    : geoPos
                      ? `พิกัดคุณ: ${geoPos.lat.toFixed(6)}, ${geoPos.lng.toFixed(6)} (±${Math.round(geoPos.accuracy)} ม.) · รัศมีที่อนุญาต ${settings.radiusMeters} ม.`
                      : `รัศมีที่อนุญาต: ${settings.radiusMeters} เมตร`}
                </p>
              </div>
            </div>

            <StoreMapView
              storeLat={settings.storeLat}
              storeLng={settings.storeLng}
              radiusMeters={settings.radiusMeters}
              userLat={geoPos?.lat ?? null}
              userLng={geoPos?.lng ?? null}
              distanceMeters={distanceMeters}
              isWithinRadius={isWithinRadius}
              heightClass="h-64"
            />

            <div className="pt-2 border-t border-[#F3ECE2] flex items-center justify-between text-xs text-[#756556]">
              <span className="inline-flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-[#8B6F4E]" />
                <span>ถ่ายรูปสดจากกล้องหน้าทุกครั้ง</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#8B6F4E]" />
                <span>สาขาลาดปลาเค้า 50</span>
              </span>
            </div>
          </section>
        </div>
      </div>

      {selectedEmployee && geoPos && distanceMeters !== null && (
        <LiveSelfieModal
          isOpen={cameraMode !== null}
          employeeName={selectedEmployee.name}
          actionLabel={cameraMode === 'checkout' ? 'ออกงาน (Check-out)' : 'เข้างาน (Check-in)'}
          distanceMeters={distanceMeters}
          lat={geoPos.lat}
          lng={geoPos.lng}
          onClose={() => setCameraMode(null)}
          onCaptureConfirmed={handleSelfieConfirmed}
        />
      )}
    </div>
  );
};
