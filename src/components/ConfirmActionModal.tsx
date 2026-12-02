import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react';
import { PendingConfirmation } from '../types/app';

interface ConfirmActionModalProps {
  confirmation: PendingConfirmation | null;
  onClose: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  confirmation,
  onClose,
}) => {
  const [submitting, setSubmitting] = useState(false);

  if (!confirmation) return null;

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await confirmation.onConfirm();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#2C221A]/45 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full sm:max-w-md bg-white border border-[#E5DCCF] rounded-t-3xl sm:rounded-2xl shadow-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                confirmation.isDestructive
                  ? 'bg-[#FDF2F2] text-[#B91C1C]'
                  : 'bg-[#F5EFE6] text-[#8B6F4E]'
              }`}
            >
              {confirmation.isDestructive ? (
                <AlertTriangle className="w-5 h-5" />
              ) : (
                <CheckCircle2 className="w-5 h-5" />
              )}
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#2C221A]">{confirmation.title}</h3>
              <p className="text-sm text-[#756556] mt-1 leading-relaxed">
                {confirmation.description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#756556] hover:bg-[#FAF7F2] transition-colors"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {confirmation.details && confirmation.details.length > 0 && (
          <div className="bg-[#FAF7F2] border border-[#E5DCCF] rounded-xl p-3.5 space-y-1.5">
            {confirmation.details.map((item, idx) => (
              <div key={idx} className="text-xs text-[#5C4430] flex items-start gap-2">
                <span className="text-[#8B6F4E] select-none">•</span>
                <span>{item}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#D7CBB9] text-sm font-medium text-[#5C4430] hover:bg-[#FAF7F2] transition-colors"
          >
            {confirmation.cancelLabel || 'ยกเลิก'}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className={`flex-1 min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium text-white flex items-center justify-center gap-2 transition-colors ${
              confirmation.isDestructive
                ? 'bg-[#B91C1C] hover:bg-[#991B1B]'
                : 'bg-[#8B6F4E] hover:bg-[#6B5337]'
            } disabled:opacity-60`}
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{confirmation.confirmLabel || 'ยืนยันดำเนินการ'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
