import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import type {
  ComputedPrayerDay,
  PrayerLocationConfig,
  SholatKey,
  SholatWindowsMap,
} from '../types/ibadah';

export interface IndonesiaCityOption {
  id: string;
  name: string;
  province: string;
  latitude: number;
  longitude: number;
  tzOffsetHours: 7 | 8 | 9;
  timezone: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';
}

export const INDONESIA_CITIES: IndonesiaCityOption[] = [
  // Jawa Timur & Pesantren Hubs
  { id: 'kediri', name: 'Kediri', province: 'Jawa Timur', latitude: -7.848, longitude: 112.0178, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'jombang', name: 'Jombang', province: 'Jawa Timur', latitude: -7.5459, longitude: 112.2331, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'surabaya', name: 'Surabaya', province: 'Jawa Timur', latitude: -7.2575, longitude: 112.7521, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'malang', name: 'Malang', province: 'Jawa Timur', latitude: -7.9666, longitude: 112.6326, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'sidoarjo', name: 'Sidoarjo', province: 'Jawa Timur', latitude: -7.4478, longitude: 112.7183, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'gresik', name: 'Gresik', province: 'Jawa Timur', latitude: -7.1567, longitude: 112.6555, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'mojokerto', name: 'Mojokerto', province: 'Jawa Timur', latitude: -7.4722, longitude: 112.4336, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'pasuruan', name: 'Pasuruan', province: 'Jawa Timur', latitude: -7.6453, longitude: 112.9075, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'probolinggo', name: 'Probolinggo', province: 'Jawa Timur', latitude: -7.7543, longitude: 113.2159, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'jember', name: 'Jember', province: 'Jawa Timur', latitude: -8.1724, longitude: 113.7007, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'banyuwangi', name: 'Banyuwangi', province: 'Jawa Timur', latitude: -8.2192, longitude: 114.3691, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'blitar', name: 'Blitar', province: 'Jawa Timur', latitude: -8.0955, longitude: 112.1609, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'tulungagung', name: 'Tulungagung', province: 'Jawa Timur', latitude: -8.0667, longitude: 111.9, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'nganjuk', name: 'Nganjuk', province: 'Jawa Timur', latitude: -7.6051, longitude: 111.9035, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'madiun', name: 'Madiun', province: 'Jawa Timur', latitude: -7.6298, longitude: 111.5239, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'ponorogo', name: 'Ponorogo', province: 'Jawa Timur', latitude: -7.8686, longitude: 111.462, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'lamongan', name: 'Lamongan', province: 'Jawa Timur', latitude: -7.1167, longitude: 112.4167, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'tuban', name: 'Tuban', province: 'Jawa Timur', latitude: -6.8976, longitude: 112.0649, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'bojonegoro', name: 'Bojonegoro', province: 'Jawa Timur', latitude: -7.1502, longitude: 111.8817, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'bangkalan', name: 'Bangkalan', province: 'Jawa Timur', latitude: -7.0455, longitude: 112.7351, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'pamekasan', name: 'Pamekasan', province: 'Jawa Timur', latitude: -7.1568, longitude: 113.4746, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'sumenep', name: 'Sumenep', province: 'Jawa Timur', latitude: -7.0083, longitude: 113.8597, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },

  // Jawa Tengah & DIY
  { id: 'semarang', name: 'Semarang', province: 'Jawa Tengah', latitude: -6.9667, longitude: 110.4167, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'yogyakarta', name: 'Yogyakarta', province: 'DI Yogyakarta', latitude: -7.7956, longitude: 110.3695, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'surakarta', name: 'Surakarta (Solo)', province: 'Jawa Tengah', latitude: -7.5755, longitude: 110.8243, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'kudus', name: 'Kudus', province: 'Jawa Tengah', latitude: -6.8048, longitude: 110.8405, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'demak', name: 'Demak', province: 'Jawa Tengah', latitude: -6.8948, longitude: 110.6383, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'rembang', name: 'Rembang (Lasem)', province: 'Jawa Tengah', latitude: -6.7086, longitude: 111.3414, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'pati', name: 'Pati', province: 'Jawa Tengah', latitude: -6.7559, longitude: 111.038, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'pekalongan', name: 'Pekalongan', province: 'Jawa Tengah', latitude: -6.8898, longitude: 109.6746, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'tegal', name: 'Tegal', province: 'Jawa Tengah', latitude: -6.8694, longitude: 109.1402, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'purwokerto', name: 'Purwokerto', province: 'Jawa Tengah', latitude: -7.4244, longitude: 109.2302, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'magelang', name: 'Magelang', province: 'Jawa Tengah', latitude: -7.4797, longitude: 110.2177, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'kebumen', name: 'Kebumen', province: 'Jawa Tengah', latitude: -7.6675, longitude: 109.6515, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'cilacap', name: 'Cilacap', province: 'Jawa Tengah', latitude: -7.7279, longitude: 109.0059, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },

  // DKI Jakarta, Banten & Jawa Barat
  { id: 'jakarta', name: 'Jakarta', province: 'DKI Jakarta', latitude: -6.2088, longitude: 106.8456, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'bandung', name: 'Bandung', province: 'Jawa Barat', latitude: -6.9175, longitude: 107.6191, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'bogor', name: 'Bogor', province: 'Jawa Barat', latitude: -6.5971, longitude: 106.806, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'depok', name: 'Depok', province: 'Jawa Barat', latitude: -6.4025, longitude: 106.7942, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'bekasi', name: 'Bekasi', province: 'Jawa Barat', latitude: -6.2383, longitude: 106.9756, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'tangerang', name: 'Tangerang', province: 'Banten', latitude: -6.1783, longitude: 106.6319, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'serang', name: 'Serang', province: 'Banten', latitude: -6.1104, longitude: 106.164, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'cirebon', name: 'Cirebon', province: 'Jawa Barat', latitude: -6.732, longitude: 108.5523, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'tasikmalaya', name: 'Tasikmalaya', province: 'Jawa Barat', latitude: -7.3274, longitude: 108.2207, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'garut', name: 'Garut', province: 'Jawa Barat', latitude: -7.2279, longitude: 107.9087, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'sukabumi', name: 'Sukabumi', province: 'Jawa Barat', latitude: -6.9277, longitude: 106.93, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },

  // Sumatra (WIB)
  { id: 'banda-aceh', name: 'Banda Aceh', province: 'Aceh', latitude: 5.5483, longitude: 95.3238, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'medan', name: 'Medan', province: 'Sumatra Utara', latitude: 3.5952, longitude: 98.6722, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'padang', name: 'Padang', province: 'Sumatra Barat', latitude: -0.9471, longitude: 100.4172, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'pekanbaru', name: 'Pekanbaru', province: 'Riau', latitude: 0.5071, longitude: 101.4478, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'batam', name: 'Batam', province: 'Kepulauan Riau', latitude: 1.0456, longitude: 104.0305, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'jambi', name: 'Jambi', province: 'Jambi', latitude: -1.6101, longitude: 103.6131, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'palembang', name: 'Palembang', province: 'Sumatra Selatan', latitude: -2.9761, longitude: 104.7754, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'bengkulu', name: 'Bengkulu', province: 'Bengkulu', latitude: -3.7928, longitude: 102.2608, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'bandar-lampung', name: 'Bandar Lampung', province: 'Lampung', latitude: -5.4292, longitude: 105.261, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },

  // Kalimantan
  { id: 'pontianak', name: 'Pontianak', province: 'Kalimantan Barat', latitude: -0.0263, longitude: 109.3425, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'palangkaraya', name: 'Palangka Raya', province: 'Kalimantan Tengah', latitude: -2.2136, longitude: 113.9108, tzOffsetHours: 7, timezone: 'Asia/Jakarta' },
  { id: 'banjarmasin', name: 'Banjarmasin', province: 'Kalimantan Selatan', latitude: -3.3186, longitude: 114.5944, tzOffsetHours: 8, timezone: 'Asia/Makassar' },
  { id: 'balikpapan', name: 'Balikpapan', province: 'Kalimantan Timur', latitude: -1.2379, longitude: 116.8529, tzOffsetHours: 8, timezone: 'Asia/Makassar' },
  { id: 'samarinda', name: 'Samarinda', province: 'Kalimantan Timur', latitude: -0.5022, longitude: 117.1536, tzOffsetHours: 8, timezone: 'Asia/Makassar' },

  // Bali, Nusa Tenggara, Sulawesi (WITA)
  { id: 'denpasar', name: 'Denpasar', province: 'Bali', latitude: -8.6705, longitude: 115.2126, tzOffsetHours: 8, timezone: 'Asia/Makassar' },
  { id: 'mataram', name: 'Mataram', province: 'NTB', latitude: -8.5833, longitude: 116.1167, tzOffsetHours: 8, timezone: 'Asia/Makassar' },
  { id: 'kupang', name: 'Kupang', province: 'NTT', latitude: -10.1772, longitude: 123.607, tzOffsetHours: 8, timezone: 'Asia/Makassar' },
  { id: 'makassar', name: 'Makassar', province: 'Sulawesi Selatan', latitude: -5.1477, longitude: 119.4327, tzOffsetHours: 8, timezone: 'Asia/Makassar' },
  { id: 'palu', name: 'Palu', province: 'Sulawesi Tengah', latitude: -0.8917, longitude: 119.8707, tzOffsetHours: 8, timezone: 'Asia/Makassar' },
  { id: 'kendari', name: 'Kendari', province: 'Sulawesi Tenggara', latitude: -3.9985, longitude: 122.5129, tzOffsetHours: 8, timezone: 'Asia/Makassar' },
  { id: 'gorontalo', name: 'Gorontalo', province: 'Gorontalo', latitude: 0.5435, longitude: 123.0568, tzOffsetHours: 8, timezone: 'Asia/Makassar' },
  { id: 'manado', name: 'Manado', province: 'Sulawesi Utara', latitude: 1.4748, longitude: 124.8421, tzOffsetHours: 8, timezone: 'Asia/Makassar' },

  // Maluku & Papua (WIT)
  { id: 'ambon', name: 'Ambon', province: 'Maluku', latitude: -3.6954, longitude: 128.1814, tzOffsetHours: 9, timezone: 'Asia/Jayapura' },
  { id: 'ternate', name: 'Ternate', province: 'Maluku Utara', latitude: 0.7893, longitude: 127.3878, tzOffsetHours: 9, timezone: 'Asia/Jayapura' },
  { id: 'sorong', name: 'Sorong', province: 'Papua Barat Daya', latitude: -0.8762, longitude: 131.2558, tzOffsetHours: 9, timezone: 'Asia/Jayapura' },
  { id: 'jayapura', name: 'Jayapura', province: 'Papua', latitude: -2.5916, longitude: 140.669, tzOffsetHours: 9, timezone: 'Asia/Jayapura' },
];

export const DEFAULT_PRAYER_LOCATION: PrayerLocationConfig = {
  latitude: -6.2088,
  longitude: 106.8456,
  city_name: 'Jakarta',
  province: 'DKI Jakarta',
  timezone: 'Asia/Jakarta',
  tz_offset_hours: 7,
  minute_offset: 0,
  source: 'default',
  schedule_mode: 'pesantren',
};

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

function dsin(deg: number): number {
  return Math.sin(deg * DEG2RAD);
}
function dcos(deg: number): number {
  return Math.cos(deg * DEG2RAD);
}
function dtan(deg: number): number {
  return Math.tan(deg * DEG2RAD);
}
function darcsin(x: number): number {
  return Math.asin(Math.max(-1, Math.min(1, x))) * RAD2DEG;
}
function darccos(x: number): number {
  return Math.acos(Math.max(-1, Math.min(1, x))) * RAD2DEG;
}
function darctan2(y: number, x: number): number {
  return Math.atan2(y, x) * RAD2DEG;
}
function darccot(x: number): number {
  return Math.atan(1 / x) * RAD2DEG;
}
function fixAngle(a: number): number {
  const r = a - 360 * Math.floor(a / 360);
  return r < 0 ? r + 360 : r;
}
function fixHour(h: number): number {
  const r = h - 24 * Math.floor(h / 24);
  return r < 0 ? r + 24 : r;
}

function julianDate(year: number, month: number, day: number): number {
  let y = year;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + B - 1524.5;
}

function sunPosition(jd: number): { decl: number; eqTime: number } {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * dsin(g) + 0.02 * dsin(2 * g));
  const e = 23.439 - 0.00000036 * D;
  const RA = darctan2(dcos(e) * dsin(L), dcos(L)) / 15;
  const decl = darcsin(dsin(e) * dsin(L));
  const eqTime = q / 15 - fixHour(RA);
  return { decl, eqTime };
}

function computeMidDay(jd: number, timeFraction: number): number {
  const { eqTime } = sunPosition(jd + timeFraction);
  return fixHour(12 - eqTime);
}

function computeSunAngleTime(
  jd: number,
  lat: number,
  angleDeg: number,
  timeFraction: number,
  direction: 'ccw' | 'cw'
): number {
  const { decl } = sunPosition(jd + timeFraction);
  const noon = computeMidDay(jd, timeFraction);
  const numerator = -dsin(angleDeg) - dsin(decl) * dsin(lat);
  const denominator = dcos(decl) * dcos(lat);
  const ratio = Math.max(-1, Math.min(1, numerator / denominator));
  const t = (1 / 15) * darccos(ratio);
  return noon + (direction === 'ccw' ? -t : t);
}

function computeAsrTime(jd: number, lat: number, shadowFactor: number, timeFraction: number): number {
  const { decl } = sunPosition(jd + timeFraction);
  const angle = -darccot(shadowFactor + dtan(Math.abs(lat - decl)));
  return computeSunAngleTime(jd, lat, angle, timeFraction, 'cw');
}

function hoursToClampedMinutes(hours: number, extraMin = 0): number {
  const total = Math.round(fixHour(hours) * 60 + extraMin);
  return Math.max(0, Math.min(1439, total));
}

export function formatTzLabel(tzOffsetHours?: number | null): string {
  if (tzOffsetHours === 8) return 'WITA';
  if (tzOffsetHours === 9) return 'WIT';
  return 'WIB';
}

export function inferIndonesiaTimezoneFromLongitude(
  longitude: number,
  latitude?: number
): { tzOffsetHours: 7 | 8 | 9; timezone: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura' } {
  // Maluku & Papua (>= 125.5°E) -> WIT (UTC+9)
  if (longitude >= 125.5) {
    return { tzOffsetHours: 9, timezone: 'Asia/Jayapura' };
  }
  // Bali, NTB, NTT, Sulawesi, East/South/North Kalimantan (>= 114.4°E, or Bali/Kalsel boundary) -> WITA (UTC+8)
  if (longitude >= 114.45 || (longitude >= 114.2 && typeof latitude === 'number' && latitude > -4.5)) {
    return { tzOffsetHours: 8, timezone: 'Asia/Makassar' };
  }
  return { tzOffsetHours: 7, timezone: 'Asia/Jakarta' };
}

export function findNearestIndonesianCity(latitude: number, longitude: number): IndonesiaCityOption {
  let best = INDONESIA_CITIES[0];
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (const city of INDONESIA_CITIES) {
    const dLat = city.latitude - latitude;
    const dLng = city.longitude - longitude;
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = city;
    }
  }
  return best;
}

export function sanitizeLocationConfig(raw: unknown): PrayerLocationConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const lat = Number(obj.latitude);
  const lng = Number(obj.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  const tzRaw = Number(obj.tz_offset_hours);
  const inferred = inferIndonesiaTimezoneFromLongitude(lng, lat);
  const tzOffsetHours =
    Number.isFinite(tzRaw) && tzRaw >= -12 && tzRaw <= 14 ? tzRaw : inferred.tzOffsetHours;
  const timezone =
    typeof obj.timezone === 'string' && obj.timezone.trim()
      ? obj.timezone.trim().slice(0, 60)
      : inferred.timezone;
  const cityName =
    typeof obj.city_name === 'string' && obj.city_name.trim()
      ? obj.city_name.trim().slice(0, 80)
      : findNearestIndonesianCity(lat, lng).name;
  const province =
    typeof obj.province === 'string' && obj.province.trim()
      ? obj.province.trim().slice(0, 80)
      : undefined;
  const minOffsetRaw = Number(obj.minute_offset);
  const minuteOffset = Number.isFinite(minOffsetRaw)
    ? Math.max(-10, Math.min(10, Math.round(minOffsetRaw)))
    : 0;
  const source =
    obj.source === 'gps' || obj.source === 'city' || obj.source === 'default'
      ? obj.source
      : 'city';

  return {
    latitude: Number(lat.toFixed(5)),
    longitude: Number(lng.toFixed(5)),
    city_name: cityName,
    ...(province ? { province } : {}),
    timezone,
    tz_offset_hours: tzOffsetHours,
    minute_offset: minuteOffset,
    source,
    updated_at: typeof obj.updated_at === 'string' ? obj.updated_at : undefined,
  };
}

export function shiftCalendarDate(tanggal: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tanggal);
  if (!m) return tanggal;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * Menghitung jadwal sholat harian standar Kemenag RI (Bimas Islam):
 * - Subuh (Fajr): 20° di bawah ufuk + ikhtiyat 2 menit
 * - Syuruq (Terbit): 0.833°
 * - Dzuhur: Zawal + ikhtiyat 2 menit
 * - Ashar: Mazhab Syafi'i (panjang bayangan = 1x benda) + ikhtiyat 2 menit
 * - Maghrib: 0.833° + ikhtiyat 2 menit
 * - Isya: 18° di bawah ufuk + ikhtiyat 2 menit
 * - Dhuha default tetap: 07:00 – 11:00
 * - Tahajud default otomatis: 01:00 – masuk waktu Subuh
 */
export function computeKemenagPrayerDay(
  tanggal: string,
  location: PrayerLocationConfig
): ComputedPrayerDay {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tanggal);
  const now = new Date();
  const year = m ? Number(m[1]) : now.getUTCFullYear();
  const month = m ? Number(m[2]) : now.getUTCMonth() + 1;
  const day = m ? Number(m[3]) : now.getUTCDate();

  const lat = location.latitude;
  const lng = location.longitude;
  const tz = location.tz_offset_hours;
  const extraOffset = Math.max(-10, Math.min(10, Math.round(location.minute_offset || 0)));

  const jd = julianDate(year, month, day) - lng / (15 * 24);
  const tzShift = tz - lng / 15;

  // Two-iteration refinement (standard PrayTimes accuracy)
  let tFajr = 5 / 24;
  let tSunrise = 6 / 24;
  let tDhuhr = 12 / 24;
  let tAsr = 15 / 24;
  let tMaghrib = 18 / 24;
  let tIsha = 19 / 24;

  for (let i = 0; i < 2; i++) {
    tFajr = computeSunAngleTime(jd, lat, 20, tFajr, 'ccw') / 24;
    tSunrise = computeSunAngleTime(jd, lat, 0.833, tSunrise, 'ccw') / 24;
    tDhuhr = computeMidDay(jd, tDhuhr) / 24;
    tAsr = computeAsrTime(jd, lat, 1, tAsr) / 24;
    tMaghrib = computeSunAngleTime(jd, lat, 0.833, tMaghrib, 'cw') / 24;
    tIsha = computeSunAngleTime(jd, lat, 18, tIsha, 'cw') / 24;
  }

  const subuh = hoursToClampedMinutes(tFajr * 24 + tzShift, 2 + extraOffset);
  const syuruqRaw = hoursToClampedMinutes(tSunrise * 24 + tzShift, extraOffset);
  const syuruq = Math.max(subuh + 30, syuruqRaw);
  const dzuhur = hoursToClampedMinutes(tDhuhr * 24 + tzShift, 2 + extraOffset);
  const ashar = Math.max(dzuhur + 60, hoursToClampedMinutes(tAsr * 24 + tzShift, 2 + extraOffset));
  const maghrib = Math.max(ashar + 60, hoursToClampedMinutes(tMaghrib * 24 + tzShift, 2 + extraOffset));
  const isya = Math.max(maghrib + 35, hoursToClampedMinutes(tIsha * 24 + tzShift, 2 + extraOffset));

  return {
    tanggal,
    subuh,
    syuruq,
    dhuhaStart: 7 * 60,
    dhuhaEnd: 11 * 60,
    dzuhur,
    ashar,
    maghrib,
    isya,
    tahajudStart: 1 * 60,
    tahajudEnd: Math.max(2 * 60, subuh),
  };
}

/**
 * Membentuk rentang buka–tutup laporan 7 waktu sholat otomatis dari jadwal Kemenag RI:
 * - Tahajud: 01:00 s.d. masuk waktu Subuh
 * - Subuh: masuk Subuh s.d. Syuruq
 * - Dhuha: 07:00 s.d. 11:00 (default tetap)
 * - Dzuhur: masuk Dzuhur s.d. masuk Ashar
 * - Ashar: masuk Ashar s.d. masuk Maghrib
 * - Maghrib: masuk Maghrib s.d. masuk Isya
 * - Isya: masuk Isya s.d. 23:59
 */
export function buildAutoSholatWindowsFromPrayerDay(day: ComputedPrayerDay): SholatWindowsMap {
  return {
    subuh: { startMinutes: day.subuh, endMinutes: day.syuruq },
    dhuha: { startMinutes: day.dhuhaStart, endMinutes: day.dhuhaEnd },
    dzuhur: { startMinutes: day.dzuhur, endMinutes: day.ashar },
    ashar: { startMinutes: day.ashar, endMinutes: day.maghrib },
    maghrib: { startMinutes: day.maghrib, endMinutes: day.isya },
    isya: { startMinutes: day.isya, endMinutes: 23 * 60 + 59 },
    tahajud: { startMinutes: day.tahajudStart, endMinutes: day.tahajudEnd },
  };
}

export function computeAutoSholatWindowsForDate(
  tanggal: string,
  location?: PrayerLocationConfig | null
): { day: ComputedPrayerDay; windows: SholatWindowsMap } {
  const loc = location || DEFAULT_PRAYER_LOCATION;
  const day = computeKemenagPrayerDay(tanggal, loc);
  return {
    day,
    windows: buildAutoSholatWindowsFromPrayerDay(day),
  };
}

export function computePrayerScheduleRange(
  startDate: string,
  daysCount: number,
  location?: PrayerLocationConfig | null
): ComputedPrayerDay[] {
  const loc = location || DEFAULT_PRAYER_LOCATION;
  const result: ComputedPrayerDay[] = [];
  for (let i = 0; i < daysCount; i++) {
    const tanggal = shiftCalendarDate(startDate, i);
    result.push(computeKemenagPrayerDay(tanggal, loc));
  }
  return result;
}

export function getLocalClockForTzOffset(
  tzOffsetHours: number,
  nowMs: number = Date.now()
): { tanggal: string; jam: string; totalMinutes: number } {
  const shifted = new Date(nowMs + tzOffsetHours * 3_600_000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = shifted.getUTCHours();
  const mm = shifted.getUTCMinutes();
  return {
    tanggal: `${year}-${month}-${day}`,
    jam: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
    totalMinutes: hh * 60 + mm,
  };
}

export interface NextPrayerInfo {
  key: SholatKey;
  label: string;
  timeMinutes: number;
  minutesRemaining: number;
  isTomorrow: boolean;
}

const NEXT_PRAYER_ORDER: { key: SholatKey; label: string; field: keyof ComputedPrayerDay }[] = [
  { key: 'subuh', label: 'Subuh', field: 'subuh' },
  { key: 'dhuha', label: 'Dhuha', field: 'dhuhaStart' },
  { key: 'dzuhur', label: 'Dzuhur', field: 'dzuhur' },
  { key: 'ashar', label: 'Ashar', field: 'ashar' },
  { key: 'maghrib', label: 'Maghrib', field: 'maghrib' },
  { key: 'isya', label: 'Isya', field: 'isya' },
];

export function getNextPrayerInfo(
  todayDay: ComputedPrayerDay,
  currentMinutes: number,
  tomorrowDay?: ComputedPrayerDay
): NextPrayerInfo {
  for (const item of NEXT_PRAYER_ORDER) {
    const t = Number(todayDay[item.field]);
    if (t > currentMinutes) {
      return {
        key: item.key,
        label: item.label,
        timeMinutes: t,
        minutesRemaining: t - currentMinutes,
        isTomorrow: false,
      };
    }
  }
  const nextSubuh = tomorrowDay ? tomorrowDay.subuh : todayDay.subuh;
  return {
    key: 'subuh',
    label: 'Subuh',
    timeMinutes: nextSubuh,
    minutesRemaining: 1440 - currentMinutes + nextSubuh,
    isTomorrow: true,
  };
}

export function formatCountdownLabel(minutesRemaining: number): string {
  const safe = Math.max(0, Math.round(minutesRemaining));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h <= 0) return `${m} mnt lagi`;
  if (m === 0) return `${h} jam lagi`;
  return `${h} jam ${m} mnt`;
}

// ============================================================================
// DEVICE LOCATION DETECTION (CAPACITOR NATIVE GPS + BROWSER GEOLOCATION)
// ============================================================================
const DEVICE_LOCATION_STORAGE_KEY = 'mutabaah_device_prayer_location_v1';

export function loadDevicePrayerLocation(): PrayerLocationConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEVICE_LOCATION_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeLocationConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveDevicePrayerLocation(loc: PrayerLocationConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEVICE_LOCATION_STORAGE_KEY, JSON.stringify(loc));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearDevicePrayerLocation(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DEVICE_LOCATION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function buildLocationFromCity(
  city: IndonesiaCityOption,
  minuteOffset = 0
): PrayerLocationConfig {
  return {
    latitude: city.latitude,
    longitude: city.longitude,
    city_name: city.name,
    province: city.province,
    timezone: city.timezone,
    tz_offset_hours: city.tzOffsetHours,
    minute_offset: Math.max(-10, Math.min(10, Math.round(minuteOffset))),
    source: 'city',
    updated_at: new Date().toISOString(),
  };
}

export async function detectDeviceLocation(minuteOffset = 0): Promise<{
  ok: boolean;
  location?: PrayerLocationConfig;
  error?: string;
}> {
  try {
    let lat: number | null = null;
    let lng: number | null = null;

    if (Capacitor.isNativePlatform()) {
      const perm = await Geolocation.checkPermissions();
      if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
        const req = await Geolocation.requestPermissions();
        if (req.location !== 'granted' && req.coarseLocation !== 'granted') {
          return {
            ok: false,
            error: 'Izin lokasi ditolak. Aktifkan izin lokasi di pengaturan HP atau pilih kota secara manual.',
          };
        }
      }
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: 12000,
        maximumAge: 300_000,
      });
      lat = pos.coords.latitude;
      lng = pos.coords.longitude;
    } else {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        return {
          ok: false,
          error: 'Browser tidak mendukung deteksi GPS. Silakan pilih kota secara manual.',
        };
      }
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 12000,
          maximumAge: 300_000,
        });
      });
      lat = pos.coords.latitude;
      lng = pos.coords.longitude;
    }

    if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return { ok: false, error: 'Koordinat GPS tidak valid. Silakan coba lagi atau pilih kota.' };
    }

    const nearest = findNearestIndonesianCity(lat, lng);
    const tzInfo = inferIndonesiaTimezoneFromLongitude(lng, lat);

    // If within ~40km of a known city, use its clean name; otherwise label as "Sekitar <City>"
    const dLatKm = (lat - nearest.latitude) * 111;
    const dLngKm = (lng - nearest.longitude) * 111 * Math.cos(lat * DEG2RAD);
    const distKm = Math.hypot(dLatKm, dLngKm);
    const cityLabel = distKm <= 45 ? nearest.name : `Sekitar ${nearest.name}`;

    const location: PrayerLocationConfig = {
      latitude: Number(lat.toFixed(5)),
      longitude: Number(lng.toFixed(5)),
      city_name: cityLabel,
      province: nearest.province,
      timezone: tzInfo.timezone,
      tz_offset_hours: tzInfo.tzOffsetHours,
      minute_offset: Math.max(-10, Math.min(10, Math.round(minuteOffset))),
      source: 'gps',
      updated_at: new Date().toISOString(),
    };

    return { ok: true, location };
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code === 1) {
      return {
        ok: false,
        error: 'Izin lokasi ditolak. Izinkan akses lokasi atau pilih kota secara manual.',
      };
    }
    if (code === 3) {
      return {
        ok: false,
        error: 'Sinyal GPS terlalu lama merespons. Coba di ruang terbuka atau pilih kota manual.',
      };
    }
    return {
      ok: false,
      error: 'Gagal mendeteksi lokasi GPS. Pastikan GPS aktif atau pilih kota secara manual.',
    };
  }
}
