import {
  AttendanceRecord,
  Employee,
  HalfDayPeriod,
  LeaveDurationMode,
  LeaveRequest,
  StoreSettings,
} from '../types/app';

export async function hashPin(scopeId: string, pin: string): Promise<string> {
  const input = `saploen_v1:${scopeId}:${pin.trim()}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16)}`;
}

export async function verifyEmployeePin(
  employee: Employee,
  rawPin: string
): Promise<boolean> {
  const cleaned = rawPin.trim();
  if (!cleaned) return false;
  if (employee.pin && cleaned === employee.pin) {
    return true;
  }
  if (employee.pinHash) {
    const computed = await hashPin(employee.id, cleaned);
    return computed === employee.pinHash;
  }
  return false;
}

export async function verifyAdminPin(
  settings: StoreSettings,
  rawPin: string
): Promise<boolean> {
  const cleaned = rawPin.trim();
  if (!cleaned) return false;
  if (settings.adminPin && cleaned === settings.adminPin) {
    return true;
  }
  if (settings.adminPinHash) {
    const computed = await hashPin('admin', cleaned);
    return computed === settings.adminPinHash;
  }
  return false;
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalMonthKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getLocalTimeHHMM(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function getLocalTimeHHMMSS(date: Date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export function formatThaiDate(date: Date): string {
  return new Intl.DateTimeFormat('th-TH', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function formatThaiDateFromKey(dateKey: string): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey || '-';
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function timeToMinutes(hhmm: string): number {
  const parts = hhmm.split(':').map(Number);
  const h = parts[0] || 0;
  const m = parts[1] || 0;
  return h * 60 + m;
}

export function calculateLateStatus(
  checkInTime: string,
  workStartTime: string,
  lateAfterTime: string
): { statusLabel: string; lateMinutes: number } {
  const checkMins = timeToMinutes(checkInTime);
  const startMins = timeToMinutes(workStartTime);
  const lateThresholdMins = timeToMinutes(lateAfterTime);

  if (checkMins >= lateThresholdMins) {
    const diff = Math.max(1, checkMins - startMins);
    return {
      statusLabel: `สาย ${diff} นาที`,
      lateMinutes: diff,
    };
  }
  return {
    statusLabel: 'ปกติ',
    lateMinutes: 0,
  };
}

export function calculateWorkingHours(checkInTime: string, checkOutTime: string): number {
  const inParts = checkInTime.split(':').map(Number);
  const outParts = checkOutTime.split(':').map(Number);
  const inSec = (inParts[0] || 0) * 3600 + (inParts[1] || 0) * 60 + (inParts[2] || 0);
  let outSec = (outParts[0] || 0) * 3600 + (outParts[1] || 0) * 60 + (outParts[2] || 0);
  if (outSec < inSec) {
    outSec += 24 * 3600;
  }
  const hours = (outSec - inSec) / 3600;
  return Math.round(hours * 100) / 100;
}

export function formatHoursLabel(hours: number | null): string {
  if (hours === null || Number.isNaN(hours)) return '-';
  const totalMins = Math.round(hours * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (m === 0) return `${h} ชม.`;
  return `${h} ชม. ${m} น.`;
}

export function calculateLeaveMetrics(params: {
  mode: LeaveDurationMode;
  startDate: string;
  endDate: string;
  halfDayPeriod: HalfDayPeriod;
  hourlyStart: string;
  hourlyEnd: string;
  workStartTime: string;
  workEndTime: string;
}): {
  durationModeLabel: string;
  dateRangeLabel: string;
  timeRangeLabel: string;
  amountLabel: string;
  amountHours: number;
  amountDays: number;
  isValid: boolean;
  error?: string;
} {
  const {
    mode,
    startDate,
    endDate,
    halfDayPeriod,
    hourlyStart,
    hourlyEnd,
    workStartTime,
    workEndTime,
  } = params;

  if (mode === 'full_day') {
    if (!startDate || !endDate) {
      return {
        durationModeLabel: 'ลาเต็มวัน',
        dateRangeLabel: '-',
        timeRangeLabel: `${workStartTime} - ${workEndTime}`,
        amountLabel: '0 วัน',
        amountHours: 0,
        amountDays: 0,
        isValid: false,
        error: 'กรุณาเลือกวันที่เริ่มต้นและสิ้นสุด',
      };
    }
    const s = new Date(`${startDate}T00:00:00`);
    const e = new Date(`${endDate}T00:00:00`);
    const diffDays = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    if (diffDays <= 0) {
      return {
        durationModeLabel: 'ลาเต็มวัน',
        dateRangeLabel: '-',
        timeRangeLabel: `${workStartTime} - ${workEndTime}`,
        amountLabel: '0 วัน',
        amountHours: 0,
        amountDays: 0,
        isValid: false,
        error: 'วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้น',
      };
    }
    const dailyHours = Math.max(1, calculateWorkingHours(workStartTime, workEndTime));
    const dateRangeLabel =
      startDate === endDate
        ? formatThaiDateFromKey(startDate)
        : `${formatThaiDateFromKey(startDate)} - ${formatThaiDateFromKey(endDate)}`;

    return {
      durationModeLabel: 'ลาเต็มวัน',
      dateRangeLabel,
      timeRangeLabel: `${workStartTime} - ${workEndTime}`,
      amountLabel: `${diffDays} วัน`,
      amountHours: Math.round(diffDays * dailyHours * 100) / 100,
      amountDays: diffDays,
      isValid: true,
    };
  }

  if (mode === 'half_day') {
    if (!startDate) {
      return {
        durationModeLabel: 'ลาครึ่งวัน',
        dateRangeLabel: '-',
        timeRangeLabel: '-',
        amountLabel: '0.5 วัน',
        amountHours: 5,
        amountDays: 0.5,
        isValid: false,
        error: 'กรุณาเลือกวันที่ลา',
      };
    }
    const timeRangeLabel =
      halfDayPeriod === 'morning'
        ? 'ครึ่งวันเช้า (10:00 - 15:00)'
        : 'ครึ่งวันบ่าย (15:00 - 20:00)';
    return {
      durationModeLabel: 'ลาครึ่งวัน',
      dateRangeLabel: formatThaiDateFromKey(startDate),
      timeRangeLabel,
      amountLabel: '0.5 วัน (5 ชม.)',
      amountHours: 5,
      amountDays: 0.5,
      isValid: true,
    };
  }

  // hourly
  if (!startDate || !hourlyStart || !hourlyEnd) {
    return {
      durationModeLabel: 'ลารายชั่วโมง',
      dateRangeLabel: '-',
      timeRangeLabel: '-',
      amountLabel: '0 ชั่วโมง',
      amountHours: 0,
      amountDays: 0,
      isValid: false,
      error: 'กรุณาระบุวันที่และช่วงเวลาที่ลา',
    };
  }
  const startM = timeToMinutes(hourlyStart);
  const endM = timeToMinutes(hourlyEnd);
  if (endM <= startM) {
    return {
      durationModeLabel: 'ลารายชั่วโมง',
      dateRangeLabel: formatThaiDateFromKey(startDate),
      timeRangeLabel: `${hourlyStart} - ${hourlyEnd}`,
      amountLabel: '0 ชั่วโมง',
      amountHours: 0,
      amountDays: 0,
      isValid: false,
      error: 'เวลาสิ้นสุดต้องมากกว่าเวลาเริ่มต้น',
    };
  }
  const hrs = Math.round(((endM - startM) / 60) * 100) / 100;
  const dailyHours = Math.max(1, calculateWorkingHours(workStartTime, workEndTime));
  return {
    durationModeLabel: 'ลารายชั่วโมง',
    dateRangeLabel: formatThaiDateFromKey(startDate),
    timeRangeLabel: `${hourlyStart} - ${hourlyEnd}`,
    amountLabel: `${hrs} ชั่วโมง`,
    amountHours: hrs,
    amountDays: Math.round((hrs / dailyHours) * 100) / 100,
    isValid: true,
  };
}

export async function stampSelfieFromVideo(params: {
  video: HTMLVideoElement;
  employeeName: string;
  actionLabel: 'เข้างาน (Check-in)' | 'ออกงาน (Check-out)';
  distanceMeters: number;
  lat: number;
  lng: number;
}): Promise<{ dataUrl: string; blob: Blob }> {
  const { video, employeeName, actionLabel, distanceMeters, lat, lng } = params;
  const rawW = video.videoWidth || 720;
  const rawH = video.videoHeight || 960;
  const maxWidth = 540;
  const scale = rawW > maxWidth ? maxWidth / rawW : 1;
  const width = Math.round(rawW * scale);
  const height = Math.round(rawH * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('ไม่สามารถสร้างภาพจากกล้องได้');
  }

  // Mirror horizontally for natural front-camera selfie
  ctx.save();
  ctx.translate(width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, width, height);
  ctx.restore();

  const now = new Date();
  const dateText = `${getLocalDateKey(now)} ${getLocalTimeHHMMSS(now)}`;
  const distText = `ระยะห่างจากร้าน ${Math.round(distanceMeters)} ม. (${lat.toFixed(5)}, ${lng.toFixed(5)})`;

  // Bottom dark gradient scrim for crisp legibility
  const barHeight = Math.max(96, Math.round(height * 0.22));
  const grad = ctx.createLinearGradient(0, height - barHeight - 24, 0, height);
  grad.addColorStop(0, 'rgba(24, 18, 14, 0)');
  grad.addColorStop(0.3, 'rgba(24, 18, 14, 0.72)');
  grad.addColorStop(1, 'rgba(24, 18, 14, 0.92)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, height - barHeight - 24, width, barHeight + 24);

  const padX = Math.max(16, Math.round(width * 0.04));
  const fontSizeLg = Math.max(15, Math.round(width * 0.033));
  const fontSizeSm = Math.max(12, Math.round(width * 0.025));

  ctx.fillStyle = '#FAF7F2';
  ctx.font = `600 ${fontSizeLg}px "Noto Sans Thai", sans-serif`;
  ctx.fillText(`สระเพลิน (Sa-Ploen) · ${actionLabel}`, padX, height - barHeight + fontSizeLg + 6);

  ctx.fillStyle = '#E8DCCB';
  ctx.font = `500 ${fontSizeSm}px "Noto Sans Thai", sans-serif`;
  ctx.fillText(`พนักงาน: ${employeeName}`, padX, height - barHeight + fontSizeLg + fontSizeSm + 18);
  ctx.fillText(`เวลา: ${dateText}`, padX, height - barHeight + fontSizeLg + fontSizeSm * 2 + 28);
  ctx.fillText(distText, padX, height - barHeight + fontSizeLg + fontSizeSm * 3 + 38);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.68);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('แปลงไฟล์รูปภาพไม่สำเร็จ'))),
      'image/jpeg',
      0.68
    );
  });

  return { dataUrl, blob };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function escapeXml(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportAttendanceCsv(records: AttendanceRecord[], filenamePrefix: string) {
  const headers = [
    'วันที่',
    'ชื่อพนักงาน',
    'ประเภท',
    'เวลาเข้า',
    'พิกัดเข้า',
    'ระยะห่างเข้า (ม.)',
    'สถานะสาย/นาที',
    'เวลาออก',
    'พิกัดออก',
    'ระยะห่างออก (ม.)',
    'ชั่วโมงทำงานรวม',
    'ลิงก์รูปถ่ายเข้า',
    'ลิงก์รูปถ่ายออก',
    'หมายเหตุ',
  ];
  const rows = records.map((r) => [
    r.date,
    r.employeeName,
    r.recordType === 'absent' ? 'ขาดงาน' : 'เข้างาน',
    r.checkInTime,
    r.checkInCoords,
    r.checkInDistance ?? '',
    r.lateStatus,
    r.checkOutTime || '-',
    r.checkOutCoords || '-',
    r.checkOutDistance ?? '',
    r.totalHours !== null ? r.totalHours.toFixed(2) : '-',
    r.checkInPhotoUrl.startsWith('data:') ? 'แนบรูปในระบบ' : r.checkInPhotoUrl,
    r.checkOutPhotoUrl.startsWith('data:') ? 'แนบรูปในระบบ' : r.checkOutPhotoUrl,
    r.note,
  ]);
  const csv = '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `${filenamePrefix}.csv`);
}

export function exportAttendanceExcel(records: AttendanceRecord[], filenamePrefix: string) {
  const headers = [
    'วันที่',
    'ชื่อพนักงาน',
    'ประเภท',
    'เวลาเข้า',
    'พิกัดเข้า',
    'ระยะห่างเข้า (ม.)',
    'สถานะสาย/นาที',
    'เวลาออก',
    'พิกัดออก',
    'ระยะห่างออก (ม.)',
    'ชั่วโมงทำงานรวม',
    'หมายเหตุ',
  ];
  const rowsXml = records
    .map(
      (r) =>
        `<Row>${[
          r.date,
          r.employeeName,
          r.recordType === 'absent' ? 'ขาดงาน' : 'เข้างาน',
          r.checkInTime,
          r.checkInCoords,
          r.checkInDistance ?? '-',
          r.lateStatus,
          r.checkOutTime || '-',
          r.checkOutCoords || '-',
          r.checkOutDistance ?? '-',
          r.totalHours !== null ? r.totalHours.toFixed(2) : '-',
          r.note,
        ]
          .map((cell) => `<Cell><Data ss:Type="String">${escapeXml(cell)}</Data></Cell>`)
          .join('')}</Row>`
    )
    .join('');

  const headerXml = `<Row>${headers
    .map((h) => `<Cell><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
    .join('')}</Row>`;

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Attendance_Log">
  <Table>${headerXml}${rowsXml}</Table>
 </Worksheet>
</Workbook>`;

  triggerDownload(
    new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' }),
    `${filenamePrefix}.xls`
  );
}

export function exportLeaveCsv(leaves: LeaveRequest[], filenamePrefix: string) {
  const headers = [
    'วันที่ส่งคำขอ',
    'ชื่อพนักงาน',
    'ประเภทการลา',
    'รูปแบบการลา',
    'วันที่ลา',
    'ช่วงเวลา',
    'จำนวนชั่วโมง/วัน',
    'เหตุผล',
    'สถานะอนุมัติ',
    'หมายเหตุผู้อนุมัติ',
  ];
  const rows = leaves.map((l) => [
    l.submittedAt,
    l.employeeName,
    l.leaveType,
    l.durationModeLabel,
    l.dateRangeLabel,
    l.timeRangeLabel,
    l.amountLabel,
    l.reason,
    l.status,
    l.reviewerNote,
  ]);
  const csv = '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `${filenamePrefix}.csv`);
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  try {
    const parts = dataUrl.split(',');
    if (parts.length < 2) return null;
    const header = parts[0];
    const base64 = parts[1];
    const mimeMatch = header.match(/data:([^;]+);base64/i);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export function getMonthsAgoDateKey(monthsAgo: number, from = new Date()): string {
  const target = new Date(from.getFullYear(), from.getMonth() - monthsAgo, from.getDate());
  return getLocalDateKey(target);
}

export function getMonthsAgoMonthKey(monthsAgo: number, from = new Date()): string {
  const target = new Date(from.getFullYear(), from.getMonth() - monthsAgo, 1);
  return getLocalMonthKey(target);
}

