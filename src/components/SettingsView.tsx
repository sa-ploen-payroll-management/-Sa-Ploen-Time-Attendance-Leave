import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
  Lock,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { Employee, StoreSettings } from '../types/app';
import {
  FIXED_STORE_ADDRESS,
  FIXED_STORE_LAT,
  FIXED_STORE_LNG,
  FIXED_STORE_MAPS_URL,
} from '../services/storageService';
import { AdminPinGate } from './AdminPinGate';
import { GoogleSignInButton } from './GoogleSignInButton';
import { StoreMapView } from './StoreMapView';

interface SettingsViewProps {
  settings: StoreSettings;
  isAdminUnlocked: boolean;
  googleUser: User | null;
  isGoogleConnected: boolean;
  isSyncing: boolean;
  onUnlockAdmin: () => void;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onSetupOrSyncSheet: (direction: 'auto' | 'pull' | 'push') => Promise<void>;
  onSaveSettings: (updated: StoreSettings) => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  isAdminUnlocked,
  googleUser,
  isGoogleConnected,
  isSyncing,
  onUnlockAdmin,
  onGoogleSignIn,
  onGoogleSignOut,
  onSetupOrSyncSheet,
  onSaveSettings,
}) => {
  const [draft, setDraft] = useState<StoreSettings>(settings);
  const [formMsg, setFormMsg] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // New employee inputs
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpPin, setNewEmpPin] = useState('');
  const [newEmpRole, setNewEmpRole] = useState('ช่างสระ-ไดร์');
  const [newEmpEmail, setNewEmpEmail] = useState('');
  const [empError, setEmpError] = useState('');

  // Inline edit employee state
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [editEmpName, setEditEmpName] = useState('');
  const [editEmpPin, setEditEmpPin] = useState('');
  const [editEmpRole, setEditEmpRole] = useState('');
  const [editEmpEmail, setEditEmpEmail] = useState('');
  const [editEmpError, setEditEmpError] = useState('');

  React.useEffect(() => {
    setDraft(settings);
  }, [settings]);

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
          {settings.ownerEmail}) จึงไม่สามารถแก้ไขการตั้งค่าร้านได้
        </p>
      </div>
    );
  }

  if (!isAdminUnlocked) {
    return (
      <AdminPinGate
        expectedPin={settings.adminPin}
        expectedPinHash={settings.adminPinHash}
        sectionLabel="หน้าตั้งค่าระบบร้าน (เฉพาะเจ้าของร้าน)"
        onUnlock={onUnlockAdmin}
      />
    );
  }

  const sheetUrl = settings.spreadsheetId
    ? `https://docs.google.com/spreadsheets/d/${settings.spreadsheetId}/edit`
    : '';

  const handleCopyLink = async () => {
    if (!sheetUrl) return;
    await navigator.clipboard.writeText(sheetUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleAddEmployee = () => {
    setEmpError('');
    const name = newEmpName.trim();
    const pin = newEmpPin.replace(/\D/g, '');
    if (!name) {
      setEmpError('กรุณากรอกชื่อพนักงาน');
      return;
    }
    if (pin.length !== 4) {
      setEmpError('รหัส PIN ของพนักงานต้องเป็นตัวเลข 4 หลัก');
      return;
    }
    const newEmp: Employee = {
      id: `emp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      pin,
      role: newEmpRole.trim() || 'พนักงาน',
      email: newEmpEmail.trim(),
      active: true,
    };
    const nextSettings: StoreSettings = {
      ...draft,
      employees: [...draft.employees, newEmp],
    };
    setDraft(nextSettings);
    setNewEmpName('');
    setNewEmpPin('');
    setNewEmpEmail('');
  };

  const handleRemoveEmployee = (id: string) => {
    if (editingEmpId === id) {
      setEditingEmpId(null);
      setEditEmpError('');
    }
    setDraft((prev) => ({
      ...prev,
      employees: prev.employees.filter((e) => e.id !== id),
    }));
  };

  const handleToggleEmployee = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      employees: prev.employees.map((e) =>
        e.id === id ? { ...e, active: !e.active } : e
      ),
    }));
  };

  const handleStartEditEmployee = (emp: Employee) => {
    setEditingEmpId(emp.id);
    setEditEmpName(emp.name);
    setEditEmpPin(emp.pin);
    setEditEmpRole(emp.role);
    setEditEmpEmail(emp.email || '');
    setEditEmpError('');
  };

  const handleCancelEditEmployee = () => {
    setEditingEmpId(null);
    setEditEmpError('');
  };

  const applyEditEmployee = (baseDraft: StoreSettings): StoreSettings | null => {
    if (!editingEmpId) return baseDraft;
    const name = editEmpName.trim();
    const pin = editEmpPin.replace(/\D/g, '');
    if (!name) {
      setEditEmpError('กรุณากรอกชื่อพนักงาน');
      return null;
    }
    if (pin.length !== 4) {
      setEditEmpError('รหัส PIN ของพนักงานต้องเป็นตัวเลข 4 หลัก');
      return null;
    }
    const next: StoreSettings = {
      ...baseDraft,
      employees: baseDraft.employees.map((e) =>
        e.id === editingEmpId
          ? {
              ...e,
              name,
              pin,
              role: editEmpRole.trim() || 'พนักงาน',
              email: editEmpEmail.trim(),
            }
          : e
      ),
    };
    setEditEmpError('');
    setEditingEmpId(null);
    return next;
  };

  const handleSaveEditEmployee = () => {
    const next = applyEditEmployee(draft);
    if (!next) return;
    setDraft(next);
    setFormMsg('แก้ไขข้อมูลพนักงานแล้ว กรุณากด “บันทึกการตั้งค่าทั้งหมด” เพื่อยืนยัน');
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormMsg('');

    const committedDraft = applyEditEmployee(draft);
    if (!committedDraft) {
      return;
    }

    const hasPinOrHash =
      (committedDraft.adminPin && committedDraft.adminPin.trim().length >= 4) ||
      Boolean(committedDraft.adminPinHash);
    if (!hasPinOrHash) {
      setFormMsg('รหัส Admin PIN ต้องมีความยาวอย่างน้อย 4 ตัวอักษร');
      return;
    }

    const updated: StoreSettings = {
      ...committedDraft,
      storeLat: FIXED_STORE_LAT,
      storeLng: FIXED_STORE_LNG,
      radiusMeters: Math.max(1, Number(committedDraft.radiusMeters) || 10),
    };

    setDraft(updated);
    await onSaveSettings(updated);
    setFormMsg(
      googleUser
        ? 'บันทึกการตั้งค่าร้านและซิงค์ขึ้นระบบกลาง Real-time เรียบร้อยแล้ว'
        : 'บันทึกในเครื่องนี้แล้ว (กด Sign in with Google ด้านบนเพื่อซิงค์ขึ้นระบบกลางให้พนักงานทุกเครื่องเห็น)'
    );
  };

  return (
    <form onSubmit={handleSaveAll} className="space-y-6">
      {/* Google Workspace Integration Card */}
      <section className="bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#F5EFE6] text-[#8B6F4E] flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#2C221A]">
                เชื่อมต่อ Google Sheets, Drive & Gmail
              </h2>
              <p className="text-xs text-[#756556] mt-0.5">
                สร้างไฟล์ Google Sheet 3 แท็บ (Attendance_Log, Leave_Requests, Settings) อัตโนมัติในบัญชีเจ้าของร้าน
              </p>
            </div>
          </div>

          {!isGoogleConnected ? (
            <GoogleSignInButton onClick={onGoogleSignIn} label="Sign in with Google" />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#15803D] font-medium inline-flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" />
                <span>{googleUser?.email || 'เชื่อมต่อบัญชี Google แล้ว'}</span>
              </span>
              <button
                type="button"
                onClick={onGoogleSignOut}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#D7CBB9] text-xs font-medium text-[#5C4430] hover:bg-[#FAF7F2] inline-flex items-center gap-1"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>ออกจากระบบ</span>
              </button>
            </div>
          )}
        </div>

        {!googleUser && (
          <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] leading-relaxed">
            <strong>สำคัญสำหรับการซิงค์ข้ามเครื่องแบบ Real-time:</strong> กรุณากด{' '}
            <strong>Sign in with Google ({settings.ownerEmail})</strong> อย่างน้อย 1 ครั้งบนเครื่องเจ้าของร้าน
            เพื่อส่งรายชื่อพนักงาน การตั้งค่า และเชื่อมฐานข้อมูลกลางให้มือถือของพนักงานทุกคนเห็นข้อมูลตรงกันทันที
          </div>
        )}

        {isGoogleConnected && (
          <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="text-xs text-[#5C4430] space-y-1.5 min-w-0">
              <div>
                สถานะไฟล์ Google Sheets:{' '}
                <strong className="text-[#2C221A]">
                  {settings.spreadsheetId ? 'สร้างและเชื่อมต่อชีตเรียบร้อยแล้ว' : 'พร้อมสร้างไฟล์ใหม่'}
                </strong>
              </div>
              {sheetUrl && (
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={sheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#8B6F4E] underline font-mono-tabular break-all"
                  >
                    <span>{sheetUrl}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="px-2.5 py-1 rounded-lg border border-[#D7CBB9] bg-white text-[11px] font-medium text-[#5C4430] inline-flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{copiedLink ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => onSetupOrSyncSheet('auto')}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{settings.spreadsheetId ? 'ซิงค์และตรวจสอบ 3 แท็บ' : 'สร้างชีต 3 แท็บอัตโนมัติ'}</span>
              </button>
              {settings.spreadsheetId && (
                <>
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => onSetupOrSyncSheet('pull')}
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-[#D7CBB9] bg-white hover:bg-[#F3ECE2] text-xs font-medium text-[#5C4430]"
                  >
                    ดึงจาก Sheets
                  </button>
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => onSetupOrSyncSheet('push')}
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-[#D7CBB9] bg-white hover:bg-[#F3ECE2] text-xs font-medium text-[#5C4430]"
                  >
                    ส่งข้อมูลทั้งหมดขึ้น Sheets
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Locked Store Coordinates + Radius + Map Preview */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#2C221A]">
                พิกัดร้านและรัศมีที่อนุญาต (Geofencing)
              </h3>
              <p className="text-xs text-[#756556] mt-0.5">
                ล็อกพิกัดร้านสระเพลิน (ลาดปลาเค้า 50) ตามตำแหน่งที่กำหนดไว้เท่านั้น
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8B6F4E]">
              <Lock className="w-3.5 h-3.5" />
              <span>ล็อกพิกัดเฉพาะสาขานี้</span>
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] space-y-1.5 text-xs">
            <p className="font-medium text-[#2C221A]">{FIXED_STORE_ADDRESS}</p>
            <a
              href={FIXED_STORE_MAPS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[#8B6F4E] hover:underline font-medium"
            >
              <span>เปิดดูพิกัดร้านบน Google Maps</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5C4430] mb-1.5">
                Latitude (ล็อกค่า)
              </label>
              <input
                type="text"
                readOnly
                value={String(FIXED_STORE_LAT)}
                className="w-full h-11 px-3 rounded-xl border border-[#E5DCCF] bg-[#F3ECE2]/60 text-sm font-mono-tabular text-[#5C4430] cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5C4430] mb-1.5">
                Longitude (ล็อกค่า)
              </label>
              <input
                type="text"
                readOnly
                value={String(FIXED_STORE_LNG)}
                className="w-full h-11 px-3 rounded-xl border border-[#E5DCCF] bg-[#F3ECE2]/60 text-sm font-mono-tabular text-[#5C4430] cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5C4430] mb-1.5">
                รัศมีที่อนุญาต (เมตร)
              </label>
              <input
                type="number"
                min={1}
                max={5000}
                value={draft.radiusMeters}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    radiusMeters: Number(e.target.value) || 10,
                  }))
                }
                className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A] focus:outline-none focus:border-[#8B6F4E] focus:bg-white"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[#F3ECE2] grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5C4430] mb-1.5">
                เวลาเข้างานปกติ
              </label>
              <input
                type="time"
                value={draft.workStartTime}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, workStartTime: e.target.value }))
                }
                className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5C4430] mb-1.5">
                เวลาเลิกงานปกติ
              </label>
              <input
                type="time"
                value={draft.workEndTime}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, workEndTime: e.target.value }))
                }
                className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5C4430] mb-1.5">
                เริ่มนับว่าสายตั้งแต่
              </label>
              <input
                type="time"
                value={draft.lateAfterTime}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, lateAfterTime: e.target.value }))
                }
                className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[#F3ECE2] grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5C4430] mb-1.5">
                รหัสผ่านเจ้าของร้าน (Admin PIN)
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={8}
                value={draft.adminPin}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, adminPin: e.target.value }))
                }
                className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm font-mono-tabular text-[#2C221A]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5C4430] mb-1.5">
                อีเมลเจ้าของร้าน (สิทธิ์เข้าดูแดชบอร์ด & รับแจ้งเตือน Gmail)
              </label>
              <input
                type="email"
                value={draft.ownerEmail}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, ownerEmail: e.target.value }))
                }
                placeholder="sa.ploen2026@gmail.com"
                className="w-full h-11 px-3 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-sm text-[#2C221A]"
              />
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-3">
          <h3 className="text-base font-semibold text-[#2C221A]">
            ตำแหน่งร้านสระเพลิน (ลาดปลาเค้า 50)
          </h3>
          <StoreMapView
            storeLat={FIXED_STORE_LAT}
            storeLng={FIXED_STORE_LNG}
            radiusMeters={Number(draft.radiusMeters) || 10}
            heightClass="h-72"
          />
          <p className="text-xs text-[#756556]">
            พิกัดถูกล็อกเป็น {FIXED_STORE_LAT}, {FIXED_STORE_LNG} และบันทึกในแท็บ{' '}
            <span className="font-mono-tabular">Settings</span> ของ Google Sheets
          </p>
        </div>
      </section>

      {/* Employee Management */}
      <section className="bg-white border border-[#E5DCCF] rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Users className="w-5 h-5 text-[#8B6F4E]" />
          <div>
            <h3 className="text-base font-semibold text-[#2C221A]">
              จัดการรายชื่อพนักงานและรหัส PIN 4 หลัก
            </h3>
            <p className="text-xs text-[#756556] mt-0.5">
              พนักงานแต่ละคนต้องใช้ PIN 4 หลักของตัวเองในการลงเวลา แจ้งลางาน และดูประวัติขาด/ลา/มาสาย
            </p>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E5DCCF] grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-[#5C4430] mb-1">ชื่อพนักงาน</label>
            <input
              type="text"
              value={newEmpName}
              onChange={(e) => setNewEmpName(e.target.value)}
              placeholder="เช่น น้องแพร"
              className="w-full h-10 px-3 rounded-xl border border-[#D7CBB9] bg-white text-sm text-[#2C221A]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#5C4430] mb-1">PIN 4 หลัก</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={newEmpPin}
              onChange={(e) => setNewEmpPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="0000"
              className="w-full h-10 px-3 rounded-xl border border-[#D7CBB9] bg-white text-sm font-mono-tabular text-center text-[#2C221A]"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-[#5C4430] mb-1">ตำแหน่ง</label>
            <input
              type="text"
              value={newEmpRole}
              onChange={(e) => setNewEmpRole(e.target.value)}
              placeholder="ช่างสระ-ไดร์"
              className="w-full h-10 px-3 rounded-xl border border-[#D7CBB9] bg-white text-sm text-[#2C221A]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#5C4430] mb-1">อีเมล (ถ้ามี)</label>
            <input
              type="email"
              value={newEmpEmail}
              onChange={(e) => setNewEmpEmail(e.target.value)}
              placeholder="name@mail.com"
              className="w-full h-10 px-3 rounded-xl border border-[#D7CBB9] bg-white text-sm text-[#2C221A]"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="button"
              onClick={handleAddEmployee}
              className="w-full h-10 px-3 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มพนักงาน</span>
            </button>
          </div>
        </div>

        {empError && <p className="text-xs text-[#B91C1C]">{empError}</p>}

        {draft.employees.length === 0 ? (
          <div className="p-6 rounded-xl border border-dashed border-[#D7CBB9] text-center text-xs text-[#756556]">
            ยังไม่มีรายชื่อพนักงาน กรุณาเพิ่มพนักงานด้านบนแล้วกด “บันทึกการตั้งค่าทั้งหมด”
          </div>
        ) : (
          <div className="divide-y divide-[#F3ECE2] border border-[#E5DCCF] rounded-xl overflow-hidden">
            {draft.employees.map((emp) => {
              const isEditing = editingEmpId === emp.id;
              if (isEditing) {
                return (
                  <div key={emp.id} className="p-4 bg-[#FAF7F2] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                      <div className="sm:col-span-3">
                        <label className="block text-xs font-medium text-[#5C4430] mb-1">
                          ชื่อพนักงาน
                        </label>
                        <input
                          type="text"
                          value={editEmpName}
                          onChange={(e) => setEditEmpName(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl border border-[#D7CBB9] bg-white text-sm text-[#2C221A]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-[#5C4430] mb-1">
                          PIN 4 หลักใหม่
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          value={editEmpPin}
                          onChange={(e) =>
                            setEditEmpPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                          }
                          placeholder="0000"
                          className="w-full h-10 px-3 rounded-xl border border-[#D7CBB9] bg-white text-sm font-mono-tabular text-center text-[#2C221A]"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-xs font-medium text-[#5C4430] mb-1">
                          ตำแหน่ง
                        </label>
                        <input
                          type="text"
                          value={editEmpRole}
                          onChange={(e) => setEditEmpRole(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl border border-[#D7CBB9] bg-white text-sm text-[#2C221A]"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="block text-xs font-medium text-[#5C4430] mb-1">
                          อีเมล (ถ้ามี)
                        </label>
                        <input
                          type="email"
                          value={editEmpEmail}
                          onChange={(e) => setEditEmpEmail(e.target.value)}
                          placeholder="name@mail.com"
                          className="w-full h-10 px-3 rounded-xl border border-[#D7CBB9] bg-white text-sm text-[#2C221A]"
                        />
                      </div>
                    </div>

                    {editEmpError && (
                      <p className="text-xs text-[#B91C1C]">{editEmpError}</p>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={handleCancelEditEmployee}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-xl border border-[#D7CBB9] bg-white hover:bg-[#F3ECE2] text-xs font-medium text-[#5C4430] inline-flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>ยกเลิก</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveEditEmployee}
                        className="min-h-[36px] px-4 py-1.5 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>ตกลงแก้ไข</span>
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={emp.id}
                  className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
                >
                  <div className="space-y-0.5">
                    <div className="font-medium text-[#2C221A] flex items-center gap-2">
                      <span>{emp.name}</span>
                      <span className="text-xs text-[#756556]">· {emp.role}</span>
                    </div>
                    <div className="text-xs text-[#756556] font-mono-tabular">
                      PIN: {emp.pin ? emp.pin : '•••• (Sign in Google เพื่อดู)'}{' '}
                      {emp.email ? `· ${emp.email}` : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleEmployee(emp.id)}
                      className={`min-h-[36px] px-3 py-1 rounded-xl border text-xs font-medium ${
                        emp.active
                          ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                          : 'border-[#E5DCCF] bg-[#FAF7F2] text-[#756556]'
                      }`}
                    >
                      {emp.active ? 'ใช้งานอยู่' : 'ปิดใช้งาน'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEditEmployee(emp)}
                      className="min-h-[36px] px-3 py-1 rounded-xl border border-[#D7CBB9] bg-white hover:bg-[#FAF7F2] text-xs font-medium text-[#5C4430] inline-flex items-center gap-1.5"
                      aria-label={`แก้ไข ${emp.name}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>แก้ไข</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveEmployee(emp.id)}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-[#B91C1C] hover:bg-[#FEF2F2]"
                      aria-label={`ลบ ${emp.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#F3ECE2]">
          {formMsg ? (
            <p className="text-xs font-medium text-[#15803D]">{formMsg}</p>
          ) : (
            <p className="text-xs text-[#756556]">
              อย่าลืมกดบันทึกทุกครั้งหลังแก้ไขข้อมูลร้านหรือรายชื่อพนักงาน
            </p>
          )}
          <button
            type="submit"
            className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            <span>บันทึกการตั้งค่าทั้งหมด</span>
          </button>
        </div>
      </section>
    </form>
  );
};
