import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { hashPin } from '../utils/geoAndTime';

interface AdminPinGateProps {
  expectedPin: string;
  expectedPinHash?: string;
  sectionLabel: string;
  onUnlock: () => void;
}

export const AdminPinGate: React.FC<AdminPinGateProps> = ({
  expectedPin,
  expectedPinHash,
  sectionLabel,
  onUnlock,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pin.trim();
    if (!cleaned) {
      setError('กรุณากรอกรหัส Admin PIN');
      return;
    }

    let matched = Boolean(expectedPin && cleaned === expectedPin);
    if (!matched && expectedPinHash) {
      const hashed = await hashPin('admin', cleaned);
      matched = hashed === expectedPinHash;
    }
    if (!matched && !expectedPin && !expectedPinHash) {
      matched = cleaned === '1234';
    }

    if (matched) {
      setError('');
      onUnlock();
    } else {
      setError('รหัส Admin PIN ไม่ถูกต้อง');
    }
  };

  return (
    <div className="max-w-md mx-auto bg-white border border-[#E5DCCF] rounded-2xl p-6 sm:p-8 space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-[#F5EFE6] text-[#8B6F4E] flex items-center justify-center shrink-0">
          <Lock className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-[#2C221A]">ยืนยันสิทธิ์เจ้าของร้าน</h2>
          <p className="text-xs text-[#756556] mt-0.5">กรอก Admin PIN เพื่อเข้าสู่{sectionLabel}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="admin-pin-input" className="block text-sm font-medium text-[#5C4430] mb-1.5">
            รหัส Admin PIN
          </label>
          <input
            id="admin-pin-input"
            type="password"
            inputMode="numeric"
            maxLength={8}
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              if (error) setError('');
            }}
            placeholder="กรอกรหัส PIN"
            className="w-full h-12 px-4 rounded-xl border border-[#D7CBB9] bg-[#FAF7F2] text-center font-mono-tabular text-lg tracking-[0.25em] text-[#2C221A] focus:outline-none focus:border-[#8B6F4E] focus:bg-white transition-colors"
            autoFocus
          />
          {error && <p className="text-xs text-[#B91C1C] mt-1.5">{error}</p>}
          {(expectedPin === '1234' || (!expectedPin && !expectedPinHash)) && (
            <p className="text-xs text-[#756556] mt-2">
              รหัสเริ่มต้นของระบบคือ <span className="font-mono-tabular font-semibold">1234</span> (สามารถเปลี่ยนได้ในหน้าตั้งค่า)
            </p>
          )}
        </div>

        <button
          type="submit"
          className="w-full min-h-[46px] rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-sm font-medium transition-colors"
        >
          ปลดล็อกเข้าใช้งาน
        </button>
      </form>
    </div>
  );
};
