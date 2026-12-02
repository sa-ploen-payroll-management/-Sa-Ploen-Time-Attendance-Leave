import { AttendanceRecord, Employee, LeaveRequest, StoreSettings } from '../types/app';

const SPREADSHEET_TITLE = 'Sa-Ploen_Attendance_System';
const PHOTO_FOLDER_NAME = 'Sa-Ploen_Verification_Photos';

export const ATTENDANCE_HEADERS = [
  'ID',
  'วันที่',
  'ชื่อพนักงาน',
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
  'ประเภท',
  'หมายเหตุ',
];

export const LEAVE_HEADERS = [
  'ID',
  'วันที่ส่งคำขอ',
  'ชื่อพนักงาน',
  'ประเภทการลา',
  'รูปแบบการลา',
  'วันที่ลา',
  'ช่วงเวลา',
  'จำนวนชั่วโมง/วัน',
  'เหตุผล',
  'ลิงก์หลักฐาน',
  'สถานะอนุมัติ',
  'หมายเหตุผู้อนุมัติ',
];

export const SETTINGS_HEADERS = ['Key', 'Value', 'UpdatedAt'];

async function googleFetch(url: string, accessToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google API error (${res.status}): ${errText}`);
  }
  return res.json();
}

export async function ensurePhotoFolder(
  accessToken: string,
  existingFolderId?: string
): Promise<string> {
  if (existingFolderId) {
    try {
      const check = await googleFetch(
        `https://www.googleapis.com/drive/v3/files/${existingFolderId}?fields=id,trashed`,
        accessToken
      );
      if (check?.id && !check.trashed) return check.id;
    } catch {
      // Create/find below
    }
  }

  const q = encodeURIComponent(
    `name='${PHOTO_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const search = await googleFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`,
    accessToken
  );
  if (search.files?.length > 0) {
    return search.files[0].id;
  }

  const created = await googleFetch('https://www.googleapis.com/drive/v3/files?fields=id', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: PHOTO_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  return created.id;
}

export async function uploadPhotoToDrive(
  accessToken: string,
  folderId: string,
  blob: Blob,
  fileName: string
): Promise<{ fileId: string; webViewLink: string }> {
  const metadata = {
    name: fileName,
    parents: [folderId],
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, fileName);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`อัปโหลดรูปภาพไปยัง Google Drive ไม่สำเร็จ (${res.status}): ${errText}`);
  }

  const data = await res.json();
  return {
    fileId: data.id,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
  };
}

export async function ensureWorkspaceSpreadsheet(
  accessToken: string,
  existingSpreadsheetId?: string
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  let spreadsheetId = existingSpreadsheetId || '';
  let existingSheets: string[] = [];

  if (spreadsheetId) {
    try {
      const meta = await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId,spreadsheetUrl,sheets.properties.title`,
        accessToken
      );
      existingSheets = (meta.sheets || []).map((s: any) => s.properties.title);
    } catch {
      spreadsheetId = '';
    }
  }

  if (!spreadsheetId) {
    const q = encodeURIComponent(
      `name='${SPREADSHEET_TITLE}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`
    );
    const search = await googleFetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`,
      accessToken
    );
    if (search.files?.length > 0) {
      spreadsheetId = search.files[0].id;
      const meta = await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId,spreadsheetUrl,sheets.properties.title`,
        accessToken
      );
      existingSheets = (meta.sheets || []).map((s: any) => s.properties.title);
    }
  }

  if (!spreadsheetId) {
    const created = await googleFetch('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        properties: { title: SPREADSHEET_TITLE },
        sheets: [
          { properties: { title: 'Attendance_Log' } },
          { properties: { title: 'Leave_Requests' } },
          { properties: { title: 'Settings' } },
        ],
      }),
    });
    spreadsheetId = created.spreadsheetId;
    existingSheets = ['Attendance_Log', 'Leave_Requests', 'Settings'];
  } else {
    const requiredTabs = ['Attendance_Log', 'Leave_Requests', 'Settings'];
    const missingTabs = requiredTabs.filter((t) => !existingSheets.includes(t));
    if (missingTabs.length > 0) {
      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requests: missingTabs.map((title) => ({ addSheet: { properties: { title } } })),
          }),
        }
      );
    }
  }

  // Ensure headers exist in all 3 tabs
  await ensureHeaderRow(accessToken, spreadsheetId, 'Attendance_Log', ATTENDANCE_HEADERS);
  await ensureHeaderRow(accessToken, spreadsheetId, 'Leave_Requests', LEAVE_HEADERS);
  await ensureHeaderRow(accessToken, spreadsheetId, 'Settings', SETTINGS_HEADERS);

  return {
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}

async function ensureHeaderRow(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  headers: string[]
) {
  const existing = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${sheetName}!A1:O1`
    )}`,
    accessToken
  );
  if (!existing.values || existing.values.length === 0 || existing.values[0].length === 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
        `${sheetName}!A1`
      )}?valueInputOption=USER_ENTERED`,
      accessToken,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [headers] }),
      }
    );
  }
}

export async function writeSettingsToSheet(
  accessToken: string,
  spreadsheetId: string,
  settings: StoreSettings
): Promise<void> {
  const now = new Date().toISOString();
  const rows: string[][] = [
    SETTINGS_HEADERS,
    ['storeName', settings.storeName, now],
    ['storeLat', settings.storeLat !== null ? String(settings.storeLat) : '', now],
    ['storeLng', settings.storeLng !== null ? String(settings.storeLng) : '', now],
    ['radiusMeters', String(settings.radiusMeters), now],
    ['workStartTime', settings.workStartTime, now],
    ['workEndTime', settings.workEndTime, now],
    ['lateAfterTime', settings.lateAfterTime, now],
    ['adminPin', settings.adminPin, now],
    ['ownerEmail', settings.ownerEmail, now],
    ['driveFolderId', settings.driveFolderId, now],
    ['employees', JSON.stringify(settings.employees), now],
  ];

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      'Settings!A1:C30'
    )}:clear`,
    accessToken,
    { method: 'POST' }
  );

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      'Settings!A1'
    )}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: rows }),
    }
  );
}

export async function writeAttendanceLogToSheet(
  accessToken: string,
  spreadsheetId: string,
  records: AttendanceRecord[]
): Promise<void> {
  const rows = [
    ATTENDANCE_HEADERS,
    ...records.map((r) => [
      r.id,
      r.date,
      r.employeeName,
      r.checkInTime,
      r.checkInCoords,
      r.checkInDistance !== null ? String(Math.round(r.checkInDistance)) : '',
      r.lateStatus,
      r.checkOutTime || '',
      r.checkOutCoords || '',
      r.checkOutDistance !== null ? String(Math.round(r.checkOutDistance)) : '',
      r.totalHours !== null ? r.totalHours.toFixed(2) : '',
      r.checkInPhotoUrl.startsWith('data:') ? '[รูปภาพในเครื่อง]' : r.checkInPhotoUrl,
      r.checkOutPhotoUrl.startsWith('data:') ? '[รูปภาพในเครื่อง]' : r.checkOutPhotoUrl,
      r.recordType === 'absent' ? 'ขาดงาน' : 'เข้างาน',
      r.note || '',
    ]),
  ];

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      'Attendance_Log!A1:O2000'
    )}:clear`,
    accessToken,
    { method: 'POST' }
  );

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      'Attendance_Log!A1'
    )}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: rows }),
    }
  );
}

export async function writeLeaveRequestsToSheet(
  accessToken: string,
  spreadsheetId: string,
  leaves: LeaveRequest[]
): Promise<void> {
  const rows = [
    LEAVE_HEADERS,
    ...leaves.map((l) => [
      l.id,
      l.submittedAt,
      l.employeeName,
      l.leaveType,
      l.durationModeLabel,
      l.dateRangeLabel,
      l.timeRangeLabel,
      l.amountLabel,
      l.reason,
      l.evidenceUrl.startsWith('data:') ? '[รูปหลักฐานในเครื่อง]' : l.evidenceUrl,
      l.status,
      l.reviewerNote || '',
    ]),
  ];

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      'Leave_Requests!A1:L2000'
    )}:clear`,
    accessToken,
    { method: 'POST' }
  );

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      'Leave_Requests!A1'
    )}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: rows }),
    }
  );
}

export async function readSettingsFromSheet(
  accessToken: string,
  spreadsheetId: string,
  fallback: StoreSettings
): Promise<StoreSettings | null> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      'Settings!A2:B30'
    )}`,
    accessToken
  );
  const rows: string[][] = res.values || [];
  if (rows.length === 0) return null;

  const map: Record<string, string> = {};
  for (const row of rows) {
    if (row[0]) map[row[0]] = row[1] ?? '';
  }

  let employees: Employee[] = fallback.employees;
  if (map.employees) {
    try {
      const parsed = JSON.parse(map.employees);
      if (Array.isArray(parsed)) employees = parsed;
    } catch {
      // Keep fallback
    }
  }

  return {
    ...fallback,
    spreadsheetId,
    storeName: map.storeName || fallback.storeName,
    storeLat: fallback.storeLat,
    storeLng: fallback.storeLng,
    radiusMeters: map.radiusMeters ? Number(map.radiusMeters) : fallback.radiusMeters,
    workStartTime: map.workStartTime || fallback.workStartTime,
    workEndTime: map.workEndTime || fallback.workEndTime,
    lateAfterTime: map.lateAfterTime || fallback.lateAfterTime,
    adminPin: map.adminPin || fallback.adminPin,
    ownerEmail: map.ownerEmail || fallback.ownerEmail,
    driveFolderId: map.driveFolderId || fallback.driveFolderId,
    employees,
  };
}

export async function readAttendanceFromSheet(
  accessToken: string,
  spreadsheetId: string,
  employees: Employee[]
): Promise<AttendanceRecord[]> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      'Attendance_Log!A2:O2000'
    )}`,
    accessToken
  );
  const rows: string[][] = res.values || [];
  return rows
    .filter((r) => r[0] && r[1] && r[2])
    .map((r) => {
      const emp = employees.find((e) => e.name === r[2]);
      const lateMatch = (r[6] || '').match(/(\d+)/);
      return {
        id: r[0],
        date: r[1],
        employeeId: emp?.id || r[2],
        employeeName: r[2],
        checkInTime: r[3] || '-',
        checkInCoords: r[4] || '-',
        checkInDistance: r[5] ? Number(r[5]) : null,
        lateStatus: r[6] || 'ปกติ',
        lateMinutes: lateMatch ? Number(lateMatch[1]) : 0,
        checkOutTime: r[7] || '',
        checkOutCoords: r[8] || '',
        checkOutDistance: r[9] ? Number(r[9]) : null,
        totalHours: r[10] ? Number(r[10]) : null,
        checkInPhotoUrl: r[11] || '',
        checkOutPhotoUrl: r[12] || '',
        recordType: r[13] === 'ขาดงาน' ? 'absent' : 'work',
        note: r[14] || '',
      };
    });
}

export async function readLeavesFromSheet(
  accessToken: string,
  spreadsheetId: string,
  employees: Employee[]
): Promise<LeaveRequest[]> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      'Leave_Requests!A2:L2000'
    )}`,
    accessToken
  );
  const rows: string[][] = res.values || [];
  return rows
    .filter((r) => r[0] && r[2])
    .map((r) => {
      const emp = employees.find((e) => e.name === r[2]);
      const modeLabel = r[4] || 'ลาเต็มวัน';
      const durationMode =
        modeLabel === 'ลาครึ่งวัน'
          ? 'half_day'
          : modeLabel === 'ลารายชั่วโมง'
            ? 'hourly'
            : 'full_day';
      const amountLabel = r[7] || '';
      const numMatch = amountLabel.match(/([\d.]+)/);
      const numVal = numMatch ? Number(numMatch[1]) : 1;
      const isHours = amountLabel.includes('ชั่วโมง') && !amountLabel.includes('วัน');
      return {
        id: r[0],
        submittedAt: r[1] || '',
        employeeId: emp?.id || r[2],
        employeeName: r[2],
        leaveType: (r[3] as LeaveRequest['leaveType']) || 'ลากิจ',
        durationMode,
        durationModeLabel: modeLabel,
        startDate: '',
        endDate: '',
        dateRangeLabel: r[5] || '-',
        timeRangeLabel: r[6] || '-',
        amountLabel,
        amountHours: isHours ? numVal : durationMode === 'half_day' ? 5 : numVal * 10,
        amountDays: isHours ? Math.round((numVal / 10) * 100) / 100 : durationMode === 'half_day' ? 0.5 : numVal,
        reason: r[8] || '',
        evidenceUrl: r[9] || '',
        status: (r[10] as LeaveRequest['status']) || 'รออนุมัติ',
        reviewerNote: r[11] || '',
      };
    });
}

export async function sendGmailNotification(
  accessToken: string,
  params: { to: string; subject: string; bodyText: string }
): Promise<void> {
  const encodedSubject = `=?UTF-8?B?${btoa(unescape(encodeURIComponent(params.subject)))}?=`;
  const mime = [
    `To: ${params.to}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    btoa(unescape(encodeURIComponent(params.bodyText))),
  ].join('\r\n');

  const raw = btoa(mime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  await googleFetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
}
