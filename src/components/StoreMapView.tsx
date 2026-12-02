import React, { useEffect, useRef } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMapView,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin } from 'lucide-react';

interface StoreMapViewProps {
  storeLat: number | null;
  storeLng: number | null;
  radiusMeters: number;
  userLat?: number | null;
  userLng?: number | null;
  distanceMeters?: number | null;
  isWithinRadius?: boolean;
  heightClass?: string;
}

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

const GeofenceCircleOverlay: React.FC<{
  center: { lat: number; lng: number };
  radius: number;
  isWithinRadius?: boolean;
}> = ({ center, radius, isWithinRadius }) => {
  const map = useMap();
  const circleRef = useRef<any>(null);

  useEffect(() => {
    const gMaps = (window as any).google?.maps;
    if (!map || !gMaps?.Circle) return;
    if (!circleRef.current) {
      circleRef.current = new gMaps.Circle({
        map,
        center,
        radius,
        strokeWeight: 2,
        fillOpacity: 0.16,
      });
    } else {
      circleRef.current.setCenter(center);
      circleRef.current.setRadius(radius);
    }

    const color = isWithinRadius === false ? '#B91C1C' : '#8B6F4E';
    circleRef.current.setOptions({
      strokeColor: color,
      fillColor: color,
    });

    return () => {
      if (circleRef.current) {
        circleRef.current.setMap(null);
        circleRef.current = null;
      }
    };
  }, [map, center, radius, isWithinRadius]);

  return null;
};

export const StoreMapView: React.FC<StoreMapViewProps> = ({
  storeLat,
  storeLng,
  radiusMeters,
  userLat = null,
  userLng = null,
  distanceMeters = null,
  isWithinRadius,
  heightClass = 'h-60',
}) => {
  if (storeLat === null || storeLng === null) {
    return (
      <div
        className={`${heightClass} w-full rounded-2xl border border-dashed border-[#D7CBB9] bg-[#FAF7F2] flex flex-col items-center justify-center p-5 text-center`}
      >
        <MapPin className="w-6 h-6 text-[#8B6F4E] mb-2" />
        <p className="text-sm font-medium text-[#2C221A]">ยังไม่ได้ตั้งค่าพิกัดร้าน</p>
        <p className="text-xs text-[#756556] mt-1">
          กรุณาให้เจ้าของร้านกำหนดพิกัดร้านในเมนู “ตั้งค่า” เพื่อเปิดใช้งานการตรวจสอบพื้นที่
        </p>
      </div>
    );
  }

  const center = { lat: storeLat, lng: storeLng };
  const externalMapUrl =
    'https://www.google.com/maps/dir//Sa-Ploen+%E0%B8%AA%E0%B8%A3%E0%B8%B0%E0%B9%80%E0%B8%9E%E0%B8%A5%E0%B8%B4%E0%B8%99+(%E0%B8%A5%E0%B8%B2%E0%B8%94%E0%B8%9B%E0%B8%A5%E0%B8%B2%E0%B9%80%E0%B8%84%E0%B9%89%E0%B8%B2+50)+1%2F14+%E0%B8%AB%E0%B9%89%E0%B8%AD%E0%B8%87+A1+%E0%B9%82%E0%B8%84%E0%B8%A3%E0%B8%87%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B9%80%E0%B8%84%E0%B8%B2%E0%B8%97%E0%B9%8C+50+%E0%B8%8B.+%E0%B8%A5%E0%B8%B2%E0%B8%94%E0%B8%9B%E0%B8%A5%E0%B8%B2%E0%B9%80%E0%B8%84%E0%B9%89%E0%B8%B2+50+%E0%B9%81%E0%B8%82%E0%B8%A7%E0%B8%87%E0%B8%88%E0%B8%A3%E0%B9%80%E0%B8%82%E0%B9%89%E0%B8%9A%E0%B8%B1%E0%B8%A7+%E0%B8%A5%E0%B8%B2%E0%B8%94%E0%B8%9E%E0%B8%A3%E0%B9%89%E0%B8%B2%E0%B8%A7+%E0%B8%81%E0%B8%A3%E0%B8%B8%E0%B8%87%E0%B9%80%E0%B8%97%E0%B8%9E%E0%B8%A1%E0%B8%AB%E0%B8%B2%E0%B8%99%E0%B8%84%E0%B8%A3+10230/@13.8342012,100.6083957,15z/data=!4m8!4m7!1m0!1m5!1m1!1s0x30e29dcc2413d4f9:0xeeb4e6ff494bcda6!2m2!1d100.6017911!2d13.8455536';

  if (MAPS_API_KEY) {
    return (
      <div className={`${heightClass} w-full rounded-2xl overflow-hidden border border-[#E5DCCF] relative`}>
        <APIProvider
          apiKey={MAPS_API_KEY}
          language="th"
          region="TH"
        >
          <GoogleMapView
            defaultCenter={center}
            center={center}
            defaultZoom={18}
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            gestureHandling="greedy"
            style={{ width: '100%', height: '100%' }}
          >
            <GeofenceCircleOverlay
              center={center}
              radius={radiusMeters}
              isWithinRadius={isWithinRadius}
            />
            <AdvancedMarker position={center} title="ร้านสระเพลิน (Sa-Ploen)">
              <Pin background="#8B6F4E" borderColor="#5C4430" glyphColor="#FAF7F2" />
            </AdvancedMarker>
            {userLat !== null && userLng !== null && (
              <AdvancedMarker position={{ lat: userLat, lng: userLng }} title="ตำแหน่งของคุณ">
                <Pin
                  background={isWithinRadius ? '#15803D' : '#B91C1C'}
                  borderColor="#FFFFFF"
                  glyphColor="#FFFFFF"
                />
              </AdvancedMarker>
            )}
          </GoogleMapView>
        </APIProvider>
      </div>
    );
  }

  // Fallback interactive SVG Geofence Radar when Google Maps JS API key is not configured yet
  const maxVisualRadius = Math.max(radiusMeters * 2, distanceMeters ?? radiusMeters, 20);
  const ratio =
    distanceMeters !== null ? Math.min(1, distanceMeters / maxVisualRadius) : 0;
  const ringRadiusPx = (radiusMeters / maxVisualRadius) * 68;

  let dx = 0;
  let dy = 0;
  if (userLat !== null && userLng !== null && distanceMeters !== null && distanceMeters > 0) {
    const angle = Math.atan2(userLng - storeLng, userLat - storeLat);
    const distPx = ratio * 68;
    dx = Math.sin(angle) * distPx;
    dy = -Math.cos(angle) * distPx;
  }

  return (
    <div
      className={`${heightClass} w-full rounded-2xl border border-[#E5DCCF] bg-[#FAF7F2] p-4 flex flex-col justify-between`}
    >
      <div className="flex items-center justify-between gap-2 text-xs text-[#756556]">
        <span className="font-mono-tabular">
          พิกัดร้าน: {storeLat.toFixed(6)}, {storeLng.toFixed(6)}
        </span>
        <a
          href={externalMapUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[#8B6F4E] hover:text-[#5C4430] font-medium whitespace-nowrap"
        >
          <span>เปิด Google Maps</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      <div className="flex items-center justify-center my-1">
        <svg viewBox="0 0 180 160" className="w-44 h-36 overflow-visible" aria-label="เรดาร์ระยะห่างร้านสระเพลิน">
          <circle
            cx="90"
            cy="80"
            r="68"
            fill="#FFFFFF"
            stroke="#E5DCCF"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <circle
            cx="90"
            cy="80"
            r={Math.max(12, ringRadiusPx)}
            fill={isWithinRadius === false ? 'rgba(185, 28, 28, 0.08)' : 'rgba(139, 111, 78, 0.14)'}
            stroke={isWithinRadius === false ? '#B91C1C' : '#8B6F4E'}
            strokeWidth="1.5"
          />
          {userLat !== null && userLng !== null && (
            <line
              x1="90"
              y1="80"
              x2={90 + dx}
              y2={80 + dy}
              stroke={isWithinRadius ? '#15803D' : '#B91C1C'}
              strokeWidth="1.5"
              strokeDasharray="3 2"
            />
          )}
          <circle cx="90" cy="80" r="6" fill="#8B6F4E" stroke="#FFFFFF" strokeWidth="2" />
          {userLat !== null && userLng !== null && (
            <circle
              cx={90 + dx}
              cy={80 + dy}
              r="6"
              fill={isWithinRadius ? '#15803D' : '#B91C1C'}
              stroke="#FFFFFF"
              strokeWidth="2"
            />
          )}
        </svg>
      </div>

      <div className="flex items-center justify-between text-xs text-[#756556]">
        <span>รัศมีที่อนุญาต: {radiusMeters} เมตร</span>
        {distanceMeters !== null ? (
          <span className="font-mono-tabular font-medium text-[#2C221A]">
            ระยะปัจจุบัน: {Math.round(distanceMeters)} ม.
          </span>
        ) : (
          <span>รอสัญญาณ GPS</span>
        )}
      </div>
    </div>
  );
};
