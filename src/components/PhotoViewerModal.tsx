import React from 'react';
import { ExternalLink, X } from 'lucide-react';

interface PhotoViewerModalProps {
  imageUrl: string | null;
  title?: string;
  onClose: () => void;
}

export const PhotoViewerModal: React.FC<PhotoViewerModalProps> = ({
  imageUrl,
  title = 'รูปถ่ายยืนยันตัวตน',
  onClose,
}) => {
  if (!imageUrl) return null;

  const isExternalLink = imageUrl.startsWith('http');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C221A]/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white border border-[#E5DCCF] rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5DCCF]">
          <h3 className="text-sm font-semibold text-[#2C221A] truncate">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#756556] hover:bg-[#FAF7F2]"
            aria-label="ปิดรูปภาพ"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 bg-[#FAF7F2] flex flex-col items-center justify-center">
          {isExternalLink ? (
            <div className="py-10 px-6 text-center space-y-3">
              <p className="text-sm text-[#5C4430]">
                รูปภาพถูกจัดเก็บอย่างปลอดภัยใน Google Drive ของร้าน
              </p>
              <a
                href={imageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#8B6F4E] text-white text-sm font-medium hover:bg-[#6B5337] transition-colors"
              >
                <span>เปิดดูรูปภาพใน Google Drive</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          ) : (
            <img
              src={imageUrl}
              alt={title}
              referrerPolicy="no-referrer"
              className="max-h-[70vh] w-auto rounded-xl object-contain border border-[#E5DCCF]"
            />
          )}
        </div>
      </div>
    </div>
  );
};
