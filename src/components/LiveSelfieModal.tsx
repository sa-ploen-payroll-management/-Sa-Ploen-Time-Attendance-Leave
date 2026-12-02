import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, VideoOff, X } from 'lucide-react';
import { stampSelfieFromVideo } from '../utils/geoAndTime';

interface LiveSelfieModalProps {
  isOpen: boolean;
  employeeName: string;
  actionLabel: 'เข้างาน (Check-in)' | 'ออกงาน (Check-out)';
  distanceMeters: number;
  lat: number;
  lng: number;
  onClose: () => void;
  onCaptureConfirmed: (result: { dataUrl: string; blob: Blob }) => void;
}

export const LiveSelfieModal: React.FC<LiveSelfieModalProps> = ({
  isOpen,
  employeeName,
  actionLabel,
  distanceMeters,
  lat,
  lng,
  onClose,
  onCaptureConfirmed,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [captured, setCaptured] = useState<{ dataUrl: string; blob: Blob } | null>(null);
  const [liveTime, setLiveTime] = useState(() => new Date().toLocaleTimeString('th-TH'));

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    setStarting(true);
    setCameraError(null);
    stopCamera();

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('เบราว์เซอร์นี้ไม่รองรับการเปิดกล้องถ่ายรูปสด');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 720 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch (err: any) {
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'ไม่ได้รับอนุญาตให้เปิดกล้อง กรุณาอนุญาตการใช้กล้องในการตั้งค่าเบราว์เซอร์'
          : err?.message || 'ไม่สามารถเปิดกล้องหน้าได้'
      );
    } finally {
      setStarting(false);
    }
  }, [stopCamera]);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setCaptured(null);
      setSubmitting(false);
      return;
    }
    startCamera();
    const timer = setInterval(() => {
      setLiveTime(new Date().toLocaleTimeString('th-TH'));
    }, 1000);
    return () => {
      clearInterval(timer);
      stopCamera();
    };
  }, [isOpen, startCamera, stopCamera]);

  if (!isOpen) return null;

  const handleCapture = async () => {
    if (!videoRef.current) return;
    try {
      const result = await stampSelfieFromVideo({
        video: videoRef.current,
        employeeName,
        actionLabel,
        distanceMeters,
        lat,
        lng,
      });
      setCaptured(result);
      stopCamera();
    } catch (err: any) {
      setCameraError(err?.message || 'เกิดข้อผิดพลาดในการถ่ายภาพ');
    }
  };

  const handleRetake = () => {
    setCaptured(null);
    startCamera();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#2C221A]/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full sm:max-w-md bg-white border border-[#E5DCCF] rounded-t-3xl sm:rounded-2xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E5DCCF]">
          <div>
            <h3 className="text-base font-semibold text-[#2C221A]">
              ถ่ายรูปยืนยันตัวตน · {actionLabel}
            </h3>
            <p className="text-xs text-[#756556] mt-0.5">
              บังคับถ่ายสดจากกล้องหน้า (ประทับเวลาและพิกัดอัตโนมัติ)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#756556] hover:bg-[#FAF7F2]"
            aria-label="ปิดกล้อง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 bg-[#FAF7F2] space-y-4">
          <div className="relative w-full aspect-[3/4] max-h-[54vh] mx-auto rounded-2xl overflow-hidden bg-[#2C221A] border border-[#D7CBB9]">
            {captured ? (
              <img
                src={captured.dataUrl}
                alt="ภาพถ่ายยืนยันตัวตน"
                className="w-full h-full object-cover"
              />
            ) : cameraError ? (
              <div className="w-full h-full flex flex-col items-center justify-center text-center p-6 text-[#FAF7F2]">
                <VideoOff className="w-8 h-8 text-[#E8DCCB] mb-3" />
                <p className="text-sm font-medium">{cameraError}</p>
                <button
                  type="button"
                  onClick={startCamera}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#8B6F4E] text-white text-xs font-medium hover:bg-[#6B5337]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>ลองเปิดกล้องอีกครั้ง</span>
                </button>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="w-full h-full object-cover -scale-x-100"
                />
                {starting && (
                  <div className="absolute inset-0 flex items-center justify-center bg-[#2C221A]/60 text-[#FAF7F2] text-xs">
                    กำลังเปิดกล้องหน้า...
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/80 via-black/45 to-transparent text-[#FAF7F2] text-xs space-y-0.5 pointer-events-none">
                  <div className="font-semibold">
                    สระเพลิน (Sa-Ploen) · {employeeName}
                  </div>
                  <div className="font-mono-tabular text-[#E8DCCB]">
                    {liveTime} · ห่างจากร้าน {Math.round(distanceMeters)} ม.
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="flex gap-2.5">
            {captured ? (
              <>
                <button
                  type="button"
                  onClick={handleRetake}
                  disabled={submitting}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border border-[#D7CBB9] bg-white text-sm font-medium text-[#5C4430] hover:bg-[#F3ECE2] flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>ถ่ายใหม่</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    if (submitting) return;
                    setSubmitting(true);
                    try {
                      await onCaptureConfirmed(captured);
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-sm font-medium disabled:opacity-60 transition-colors"
                >
                  {submitting ? 'กำลังส่งข้อมูล...' : 'ยืนยันส่งข้อมูล'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleCapture}
                disabled={Boolean(cameraError) || starting}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#8B6F4E] hover:bg-[#6B5337] text-white text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
              >
                <Camera className="w-4 h-4" />
                <span>ถ่ายรูปยืนยันตัวตน</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
