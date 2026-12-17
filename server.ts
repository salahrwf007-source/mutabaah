import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_SHOLAT_WINDOWS,
  formatMinutesToHHMM,
} from './src/types/ibadah.ts';
import type {
  AuditHistoryItem,
  DailyLogRow,
  HaidEndSlot,
  HaidPeriodRow,
  MonthCalendarDaySummary,
  SantriAccountRow,
  SholatDataMap,
  SholatKey,
  SholatStatus,
  SholatWindowsMap,
  UstadzahDailyLogView,
} from './src/types/ibadah.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const EDIT_WINDOW_MS = 20 * 60 * 1000;

const SHOLAT_KEYS: SholatKey[] = [
  'subuh',
  'dhuha',
  'dzuhur',
  'ashar',
  'maghrib',
  'isya',
  'tahajud',
];
const SHOLAT_LABELS: Record<SholatKey, string> = {
  subuh: 'Subuh',
  dhuha: 'Dhuha',
  dzuhur: 'Dzuhur',
  ashar: 'Ashar',
  maghrib: 'Maghrib',
  isya: 'Isya',
  tahajud: 'Tahajud',
};
const VALID_SHOLAT_STATUSES: Set<string> = new Set(['Jamaah', 'Munfarid']);
const VALID_SHOLAT_KEYS: Set<string> = new Set(SHOLAT_KEYS);
const VALID_HAID_END_SLOTS: Set<string> = new Set([...SHOLAT_KEYS, 'after_all']);
const HAID_CHRONO_INDEX: Record<string, number> = {
  tahajud: 0,
  subuh: 1,
  dhuha: 2,
  dzuhur: 3,
  ashar: 4,
  maghrib: 5,
  isya: 6,
  after_all: 7,
};
const HAID_SELECT_COLS =
  'id, admin_id, santri_id, start_date, start_slot, end_date, end_slot, status, note, started_by_role, ended_by_role, ended_at, cancelled_at, cancel_reason, created_at, updated_at';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const LOCAL_SECRET_FILE = path.join(DATA_DIR, 'local-secret.key');
const LOCAL_STORE_FILE = path.join(DATA_DIR, 'mutabaah-store.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadOrCreateLocalSecret(): string {
  try {
    ensureDataDir();
    if (fs.existsSync(LOCAL_SECRET_FILE)) {
      const existing = fs.readFileSync(LOCAL_SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(LOCAL_SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

// ============================================================================
// SECURITY HELPERS (SCRYPT HASHING & HMAC BEARER SESSION)
// ============================================================================
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  (process.env.CREDENTIAL_ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
    ? crypto
        .createHash('sha256')
        .update(
          `mutabaah-session-v1:${
            process.env.CREDENTIAL_ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
          }`
        )
        .digest('hex')
    : loadOrCreateLocalSecret());

function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(plain: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(plain, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

const CREDENTIAL_KEY_SOURCE =
  process.env.CREDENTIAL_ENCRYPTION_KEY ||
  process.env.SESSION_SECRET ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  SESSION_SECRET;
const CREDENTIAL_AES_KEY = crypto
  .createHash('sha256')
  .update(`mutabaah-cred-v1:${CREDENTIAL_KEY_SOURCE}`)
  .digest();

function encryptCredentialPin(pin: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', CREDENTIAL_AES_KEY, iv);
  const enc = Buffer.concat([cipher.update(pin, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `encv1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptCredentialPin(stored: string | null | undefined): string | null {
  if (!stored || !stored.startsWith('encv1:')) return null;
  const parts = stored.split(':');
  if (parts.length !== 4) return null;
  try {
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const enc = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', CREDENTIAL_AES_KEY, iv);
    decipher.setAuthTag(tag);
    const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

function formatKelasKamar(kelas: string, kamar: string): string {
  const k = kelas.trim();
  const km = kamar.trim();
  if (k && km) return `${k} · ${km}`;
  return k || km || '-';
}

function splitKelasKamar(row: {
  kelas?: string | null;
  kamar?: string | null;
  kelas_kamar?: string | null;
}): { kelas: string; kamar: string; kelas_kamar: string } {
  const rawKelas = String(row.kelas || '').trim();
  const rawKamar = String(row.kamar || '').trim();
  if (rawKelas || rawKamar) {
    return {
      kelas: rawKelas,
      kamar: rawKamar,
      kelas_kamar: formatKelasKamar(rawKelas, rawKamar),
    };
  }
  const combined = String(row.kelas_kamar || '').trim();
  const sepMatch = combined.split(/\s*[·|/]\s*/);
  if (sepMatch.length >= 2) {
    const k = sepMatch[0].trim();
    const km = sepMatch.slice(1).join(' ').trim();
    return { kelas: k, kamar: km, kelas_kamar: formatKelasKamar(k, km) };
  }
  return { kelas: combined, kamar: '', kelas_kamar: combined || '-' };
}

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === '42703' || /column .* does not exist/i.test(err.message || '');
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === 'PGRST205' ||
    err.code === '42P01' ||
    /Could not find the table|relation .* does not exist/i.test(err.message || '')
  );
}

function escapeIlikeLiteral(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

interface SessionPayload {
  role: 'ustadzah' | 'santri';
  id: string;
  admin_id?: string;
  nama: string;
  email?: string;
  kelas?: string;
  kamar?: string;
  kelas_kamar?: string;
  exp: number;
}

const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE_NAME = 'mutabaah_session';

function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + SESSION_DURATION_MS,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

// ============================================================================
// SERVER WIB TIMEZONE HELPERS (ANTI-MANIPULATION)
// ============================================================================
function getWibInfo(date: Date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) {
    map[part.type] = part.value;
  }
  const hour = Number(map.hour === '24' ? '0' : map.hour);
  const minute = Number(map.minute);
  return {
    tanggal: `${map.year}-${map.month}-${map.day}`,
    jam: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
    iso: date.toISOString(),
  };
}

// ============================================================================
// ANOMALY DETECTION ENGINE
// ============================================================================
function computeAnomalyFlags(log: {
  sholat_data: SholatDataMap;
  edit_count: number;
}): string[] {
  const flags: string[] = [];

  const entries = SHOLAT_KEYS.map((k) => log.sholat_data[k]).filter(
    (v): v is NonNullable<typeof v> => Boolean(v)
  );

  if (entries.some((e) => e.is_late_report)) {
    flags.push('Terlambat Lapor');
  }

  if (log.edit_count > 0) {
    flags.push('Diedit');
  }

  const lateNightTimes = entries
    .map((e) => {
      const wib = getWibInfo(new Date(e.reported_at));
      return { ms: new Date(e.reported_at).getTime(), totalMin: wib.totalMinutes };
    })
    .filter((t) => t.totalMin >= 21 * 60)
    .sort((a, b) => a.ms - b.ms);

  let isBorongan = false;
  if (lateNightTimes.length >= 3) {
    const span = lateNightTimes[lateNightTimes.length - 1].ms - lateNightTimes[0].ms;
    if (span <= 5 * 60 * 1000) {
      isBorongan = true;
    }
  }

  const reasons: string[] = [];
  if (isBorongan) reasons.push('Borongan Larut Malam');
  if (log.edit_count >= 3) reasons.push('Edit Berulang');

  if (reasons.length > 0) {
    flags.push(`Perlu Dicek: ${reasons.join(', ')}`);
  }

  return flags;
}

// ============================================================================
// SUPABASE CONNECTION OR EMPTY IN-MEMORY STORE
// ============================================================================
const SUPABASE_URL = (
  process.env.VITE_SUPABASE_URL || 'https://pquntaraoocajpjrjgbb.supabase.co'
).trim();
const SUPABASE_ANON_KEY = (
  process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_FXKM5uWfU_7T82SXouRG1w_LsBeEoQ7'
).trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const HAS_SUPABASE_AUTH = Boolean(SUPABASE_URL && (SUPABASE_ANON_KEY || SUPABASE_SERVICE_ROLE_KEY));
const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

const supabaseAdmin: SupabaseClient | null = USE_SUPABASE
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

function createSupabaseAuthClient(accessToken?: string): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY || SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(accessToken
      ? {
          global: {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        }
      : {}),
  });
}

// Server-side Admin Registration Code (ENV overrides first-run claim)
let claimedRegCodeHash: string | null = null;

function getEnvRegCode(): string {
  return (process.env.USTADZAH_REG_CODE || process.env.VITE_USTADZAH_REG_CODE || '').trim();
}

function isRegCodeConfigured(): boolean {
  return Boolean(getEnvRegCode() || claimedRegCodeHash);
}

function verifyRegCode(input: string): boolean {
  const envCode = getEnvRegCode();
  if (envCode) {
    const a = Buffer.from(input);
    const b = Buffer.from(envCode);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (claimedRegCodeHash) {
    return verifySecret(input, claimedRegCodeHash);
  }
  return false;
}

// ============================================================================
// IN-MEMORY STORE (Starts Empty — Multi-Admin Isolated via admin_id)
// ============================================================================
interface StoreAdmin {
  id: string;
  nama: string;
  email: string;
  password_hash: string;
  created_at: string;
}

interface StoreSantri {
  id: string;
  admin_id: string;
  uuid?: string;
  nama_lengkap: string;
  kelas: string;
  kamar: string;
  kelas_kamar: string;
  pin_hash: string;
  pin_encrypted: string;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at?: string;
}

const storeAdmins: StoreAdmin[] = [];
const storeSantris: StoreSantri[] = [];
const storeLogs: DailyLogRow[] = [];
const storeAudits: AuditHistoryItem[] = [];
const storeHaidPeriods: HaidPeriodRow[] = [];
const storeSholatWindows = new Map<string, SholatWindowsMap>();

interface LocalStoreSnapshot {
  claimedRegCodeHash: string | null;
  admins: StoreAdmin[];
  santris: StoreSantri[];
  logs: DailyLogRow[];
  audits: AuditHistoryItem[];
  haidPeriods?: HaidPeriodRow[];
  sholatWindows: Record<string, SholatWindowsMap>;
}

function loadLocalStore() {
  try {
    if (!fs.existsSync(LOCAL_STORE_FILE)) return;
    const raw = fs.readFileSync(LOCAL_STORE_FILE, 'utf8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw) as Partial<LocalStoreSnapshot>;
    if (typeof parsed.claimedRegCodeHash === 'string' && parsed.claimedRegCodeHash) {
      claimedRegCodeHash = parsed.claimedRegCodeHash;
    }
    if (Array.isArray(parsed.admins)) {
      storeAdmins.push(...parsed.admins);
    }
    if (Array.isArray(parsed.santris)) {
      storeSantris.push(...parsed.santris);
    }
    if (Array.isArray(parsed.logs)) {
      storeLogs.push(...parsed.logs);
    }
    if (Array.isArray(parsed.audits)) {
      storeAudits.push(...parsed.audits);
    }
    if (Array.isArray(parsed.haidPeriods)) {
      storeHaidPeriods.push(...parsed.haidPeriods);
    }
    if (parsed.sholatWindows && typeof parsed.sholatWindows === 'object') {
      for (const [adminId, win] of Object.entries(parsed.sholatWindows)) {
        storeSholatWindows.set(adminId, normalizeSholatWindows(win));
      }
    }
  } catch (err) {
    console.warn('Gagal memuat local store:', err);
  }
}

function persistLocalStore() {
  try {
    ensureDataDir();
    const sholatWindowsObj: Record<string, SholatWindowsMap> = {};
    for (const [adminId, win] of storeSholatWindows.entries()) {
      sholatWindowsObj[adminId] = win;
    }
    const snapshot: LocalStoreSnapshot = {
      claimedRegCodeHash,
      admins: storeAdmins,
      santris: storeSantris,
      logs: storeLogs,
      audits: storeAudits,
      haidPeriods: storeHaidPeriods,
      sholatWindows: sholatWindowsObj,
    };
    const tmpFile = `${LOCAL_STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(snapshot), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, LOCAL_STORE_FILE);
  } catch (err) {
    console.warn('Gagal menyimpan local store:', err);
  }
}

loadLocalStore();

function cloneDefaultSholatWindows(): SholatWindowsMap {
  return {
    subuh: { ...DEFAULT_SHOLAT_WINDOWS.subuh },
    dhuha: { ...DEFAULT_SHOLAT_WINDOWS.dhuha },
    dzuhur: { ...DEFAULT_SHOLAT_WINDOWS.dzuhur },
    ashar: { ...DEFAULT_SHOLAT_WINDOWS.ashar },
    maghrib: { ...DEFAULT_SHOLAT_WINDOWS.maghrib },
    isya: { ...DEFAULT_SHOLAT_WINDOWS.isya },
    tahajud: { ...DEFAULT_SHOLAT_WINDOWS.tahajud },
  };
}

function normalizeSholatWindows(raw: unknown): SholatWindowsMap {
  const result = cloneDefaultSholatWindows();
  if (!raw || typeof raw !== 'object') return result;
  const obj = raw as Record<string, unknown>;
  for (const key of SHOLAT_KEYS) {
    const slot = obj[key];
    if (!slot || typeof slot !== 'object') continue;
    const s = slot as Record<string, unknown>;
    const start = Number(s.startMinutes);
    const end = Number(s.endMinutes);
    if (
      Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= 0 &&
      end <= 1439 &&
      start < end
    ) {
      result[key] = { startMinutes: start, endMinutes: end };
    }
  }
  return result;
}

function sanitizeSholatWindowsStrict(raw: unknown): SholatWindowsMap | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const next = cloneDefaultSholatWindows();
  for (const key of SHOLAT_KEYS) {
    const slot = obj[key];
    if (!slot || typeof slot !== 'object') return null;
    const s = slot as Record<string, unknown>;
    const start = Number(s.startMinutes);
    const end = Number(s.endMinutes);
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end > 1439 ||
      start >= end
    ) {
      return null;
    }
    next[key] = { startMinutes: start, endMinutes: end };
  }
  return next;
}

function shiftWibDateStr(baseTanggal: string, deltaDays: number): string {
  try {
    const dt = new Date(`${baseTanggal}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return dt.toISOString().slice(0, 10);
  } catch {
    return baseTanggal;
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizeUuid(val: unknown): string | null {
  const s = String(val || '').trim();
  return UUID_REGEX.test(s) ? s.toLowerCase() : null;
}

interface PrayerLocationConfigServer {
  latitude: number;
  longitude: number;
  city_name: string;
  province?: string;
  timezone: string;
  tz_offset_hours: number;
  minute_offset: number;
  source: 'gps' | 'city' | 'default';
  schedule_mode?: 'pesantren' | 'daerah';
  updated_at?: string;
}

const DEFAULT_PRAYER_LOCATION_SERVER: PrayerLocationConfigServer = {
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

function formatTzLabelServer(tzOffsetHours?: number | null): string {
  if (tzOffsetHours === 8) return 'WITA';
  if (tzOffsetHours === 9) return 'WIT';
  return 'WIB';
}

function distanceKmServer(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const avgLatRad = ((lat1 + lat2) / 2) * (Math.PI / 180);
  const dLatKm = (lat1 - lat2) * 111.32;
  const dLngKm = (lng1 - lng2) * 111.32 * Math.cos(avgLatRad);
  return Math.hypot(dLatKm, dLngKm);
}

interface SlotRecordedLocationServer {
  city_name: string;
  tz_offset_hours: number;
  latitude: number;
  longitude: number;
  location_source: 'gps' | 'city' | 'pesantren';
}

function extractSlotLocationServer(
  sholatData?: SholatDataMap | null
): SlotRecordedLocationServer | null {
  if (!sholatData || typeof sholatData !== 'object') return null;
  let best: { ms: number; loc: SlotRecordedLocationServer } | null = null;
  for (const k of SHOLAT_KEYS) {
    const entry = sholatData[k];
    if (
      !entry ||
      typeof entry.latitude !== 'number' ||
      typeof entry.longitude !== 'number' ||
      typeof entry.tz_offset_hours !== 'number'
    ) {
      continue;
    }
    const ms = new Date(entry.reported_at || 0).getTime() || 0;
    const loc: SlotRecordedLocationServer = {
      city_name: (entry.city_name || 'Indonesia').trim(),
      tz_offset_hours: entry.tz_offset_hours,
      latitude: entry.latitude,
      longitude: entry.longitude,
      location_source:
        entry.location_source === 'gps' ||
        entry.location_source === 'city' ||
        entry.location_source === 'pesantren'
          ? entry.location_source
          : 'city',
    };
    if (!best || ms >= best.ms) {
      best = { ms, loc };
    }
  }
  return best?.loc || null;
}

function getClockInfoForTzOffsetServer(
  tzOffsetHours: number,
  now: Date = new Date()
): { tanggal: string; jam: string; totalMinutes: number; iso: string } {
  const shifted = new Date(now.getTime() + tzOffsetHours * 3_600_000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = shifted.getUTCHours();
  const mm = shifted.getUTCMinutes();
  return {
    tanggal: `${year}-${month}-${day}`,
    jam: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
    totalMinutes: hh * 60 + mm,
    iso: now.toISOString(),
  };
}

function sanitizePrayerLocationServer(raw: unknown): PrayerLocationConfigServer | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const lat = Number(obj.latitude);
  const lng = Number(obj.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }
  const tzRaw = Math.round(Number(obj.tz_offset_hours));
  const isIndonesia = lat >= -12 && lat <= 7 && lng >= 94 && lng <= 142;
  const inferredTz = isIndonesia
    ? lng >= 125.5
      ? 9
      : lng >= 114.45
        ? 8
        : 7
    : Math.max(-12, Math.min(14, Math.round(lng / 15)));
  let tzOffsetHours = inferredTz;
  if (Number.isFinite(tzRaw)) {
    if (isIndonesia) {
      if ((tzRaw === 7 || tzRaw === 8 || tzRaw === 9) && Math.abs(tzRaw - inferredTz) <= 1) {
        tzOffsetHours = tzRaw;
      }
    } else if (tzRaw >= -12 && tzRaw <= 14 && Math.abs(tzRaw - inferredTz) <= 2) {
      tzOffsetHours = tzRaw;
    }
  }
  const timezone =
    typeof obj.timezone === 'string' && obj.timezone.trim()
      ? obj.timezone.trim().slice(0, 60)
      : tzOffsetHours === 9
        ? 'Asia/Jayapura'
        : tzOffsetHours === 8
          ? 'Asia/Makassar'
          : 'Asia/Jakarta';
  const cityName =
    typeof obj.city_name === 'string' && obj.city_name.trim()
      ? obj.city_name.trim().slice(0, 80)
      : 'Indonesia';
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
  const scheduleMode: 'pesantren' | 'daerah' =
    obj.schedule_mode === 'daerah' ? 'daerah' : 'pesantren';
  return {
    latitude: Number(lat.toFixed(5)),
    longitude: Number(lng.toFixed(5)),
    city_name: cityName,
    ...(province ? { province } : {}),
    timezone,
    tz_offset_hours: tzOffsetHours,
    minute_offset: minuteOffset,
    source,
    schedule_mode: scheduleMode,
    updated_at: typeof obj.updated_at === 'string' ? obj.updated_at : new Date().toISOString(),
  };
}

function computeKemenagWindowsServer(
  tanggal: string,
  loc: PrayerLocationConfigServer
): SholatWindowsMap {
  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;
  const dsin = (d: number) => Math.sin(d * DEG2RAD);
  const dcos = (d: number) => Math.cos(d * DEG2RAD);
  const dtan = (d: number) => Math.tan(d * DEG2RAD);
  const darcsin = (x: number) => Math.asin(Math.max(-1, Math.min(1, x))) * RAD2DEG;
  const darccos = (x: number) => Math.acos(Math.max(-1, Math.min(1, x))) * RAD2DEG;
  const darctan2 = (y: number, x: number) => Math.atan2(y, x) * RAD2DEG;
  const darccot = (x: number) => Math.atan(1 / x) * RAD2DEG;
  const fixAngle = (a: number) => {
    const r = a - 360 * Math.floor(a / 360);
    return r < 0 ? r + 360 : r;
  };
  const fixHour = (h: number) => {
    const r = h - 24 * Math.floor(h / 24);
    return r < 0 ? r + 24 : r;
  };

  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tanggal);
  const now = new Date();
  let y = m ? Number(m[1]) : now.getUTCFullYear();
  let mo = m ? Number(m[2]) : now.getUTCMonth() + 1;
  const d = m ? Number(m[3]) : now.getUTCDate();
  if (mo <= 2) {
    y -= 1;
    mo += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  const jd0 = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (mo + 1)) + d + B - 1524.5;
  const jd = jd0 - loc.longitude / (15 * 24);
  const tzShift = loc.tz_offset_hours - loc.longitude / 15;
  const extraOffset = Math.max(-10, Math.min(10, Math.round(loc.minute_offset || 0)));

  const sunPos = (j: number) => {
    const D = j - 2451545.0;
    const g = fixAngle(357.529 + 0.98560028 * D);
    const q = fixAngle(280.459 + 0.98564736 * D);
    const L = fixAngle(q + 1.915 * dsin(g) + 0.02 * dsin(2 * g));
    const e = 23.439 - 0.00000036 * D;
    const RA = darctan2(dcos(e) * dsin(L), dcos(L)) / 15;
    return { decl: darcsin(dsin(e) * dsin(L)), eqTime: q / 15 - fixHour(RA) };
  };
  const midDay = (tf: number) => fixHour(12 - sunPos(jd + tf).eqTime);
  const sunAngle = (ang: number, tf: number, dir: 'ccw' | 'cw') => {
    const { decl } = sunPos(jd + tf);
    const noon = midDay(tf);
    const ratio = Math.max(
      -1,
      Math.min(1, (-dsin(ang) - dsin(decl) * dsin(loc.latitude)) / (dcos(decl) * dcos(loc.latitude)))
    );
    const t = (1 / 15) * darccos(ratio);
    return noon + (dir === 'ccw' ? -t : t);
  };
  const asrTime = (tf: number) => {
    const { decl } = sunPos(jd + tf);
    const ang = -darccot(1 + dtan(Math.abs(loc.latitude - decl)));
    return sunAngle(ang, tf, 'cw');
  };

  let tFajr = 5 / 24;
  let tSun = 6 / 24;
  let tDhuhr = 12 / 24;
  let tAsr = 15 / 24;
  let tMag = 18 / 24;
  let tIsha = 19 / 24;
  for (let i = 0; i < 2; i++) {
    tFajr = sunAngle(20, tFajr, 'ccw') / 24;
    tSun = sunAngle(0.833, tSun, 'ccw') / 24;
    tDhuhr = midDay(tDhuhr) / 24;
    tAsr = asrTime(tAsr) / 24;
    tMag = sunAngle(0.833, tMag, 'cw') / 24;
    tIsha = sunAngle(18, tIsha, 'cw') / 24;
  }

  const toMin = (h: number, add: number) => Math.max(0, Math.min(1439, Math.round(fixHour(h) * 60 + add)));
  const subuh = toMin(tFajr * 24 + tzShift, 2 + extraOffset);
  const syuruq = Math.max(subuh + 30, toMin(tSun * 24 + tzShift, extraOffset));
  const dzuhur = toMin(tDhuhr * 24 + tzShift, 2 + extraOffset);
  const ashar = Math.max(dzuhur + 60, toMin(tAsr * 24 + tzShift, 2 + extraOffset));
  const maghrib = Math.max(ashar + 60, toMin(tMag * 24 + tzShift, 2 + extraOffset));
  const isya = Math.max(maghrib + 35, toMin(tIsha * 24 + tzShift, 2 + extraOffset));

  return {
    subuh: { startMinutes: subuh, endMinutes: syuruq },
    dhuha: { startMinutes: 7 * 60, endMinutes: 11 * 60 },
    dzuhur: { startMinutes: dzuhur, endMinutes: ashar },
    ashar: { startMinutes: ashar, endMinutes: maghrib },
    maghrib: { startMinutes: maghrib, endMinutes: isya },
    isya: { startMinutes: isya, endMinutes: 23 * 60 + 59 },
    tahajud: { startMinutes: 1 * 60, endMinutes: Math.max(2 * 60, subuh) },
  };
}

const storeSholatWindowsUpdatedAt = new Map<string, string>();
const storeSholatLocations = new Map<string, PrayerLocationConfigServer>();

async function getAdminSholatWindowsWithMeta(
  adminId: string
): Promise<{
  windows: SholatWindowsMap;
  locationConfig: PrayerLocationConfigServer;
  updatedAt: string | null;
}> {
  const cachedLoc = storeSholatLocations.get(adminId);
  if (cachedLoc) {
    const localClock = getClockInfoForTzOffsetServer(cachedLoc.tz_offset_hours);
    return {
      windows: computeKemenagWindowsServer(localClock.tanggal, cachedLoc),
      locationConfig: cachedLoc,
      updatedAt: storeSholatWindowsUpdatedAt.get(adminId) || null,
    };
  }

  let rawStored: Record<string, unknown> | null = null;
  let updatedAt: string | null = storeSholatWindowsUpdatedAt.get(adminId) || null;

  if (supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin
        .from('admin_sholat_settings')
        .select('sholat_windows, updated_at')
        .eq('admin_id', adminId)
        .maybeSingle();

      if (!error && data?.sholat_windows && typeof data.sholat_windows === 'object') {
        rawStored = data.sholat_windows as Record<string, unknown>;
        updatedAt = (data.updated_at as string | null | undefined) || null;
      }
    } catch {
      // Fallback to auth metadata if table not migrated yet
    }

    if (!rawStored) {
      try {
        const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(adminId);
        const metaWindows = userRes?.user?.user_metadata?.mutabaah_sholat_windows;
        if (metaWindows && typeof metaWindows === 'object') {
          rawStored = metaWindows as Record<string, unknown>;
        }
      } catch {
        // Fallback to defaults
      }
    }
  } else {
    const localWin = storeSholatWindows.get(adminId) as unknown as Record<string, unknown> | undefined;
    if (localWin && typeof localWin === 'object') {
      rawStored = localWin;
    }
  }

  const savedLoc =
    sanitizePrayerLocationServer(rawStored?._location) || DEFAULT_PRAYER_LOCATION_SERVER;
  storeSholatLocations.set(adminId, savedLoc);
  if (updatedAt) storeSholatWindowsUpdatedAt.set(adminId, updatedAt);

  const localClock = getClockInfoForTzOffsetServer(savedLoc.tz_offset_hours);
  return {
    windows: computeKemenagWindowsServer(localClock.tanggal, savedLoc),
    locationConfig: savedLoc,
    updatedAt,
  };
}

async function getAdminSholatWindows(adminId: string): Promise<SholatWindowsMap> {
  const meta = await getAdminSholatWindowsWithMeta(adminId);
  return meta.windows;
}

async function ensureUstadzahProfile(
  adminId: string,
  nama?: string,
  email?: string
): Promise<void> {
  if (!supabaseAdmin) return;
  try {
    const { data: existing } = await supabaseAdmin
      .from('ustadzah_accounts')
      .select('id')
      .eq('id', adminId)
      .maybeSingle();
    if (existing) return;

    let resolvedEmail = (email || '').trim().toLowerCase();
    let resolvedNama = (nama || '').trim();
    if (!resolvedEmail || !resolvedNama) {
      const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(adminId);
      resolvedEmail = resolvedEmail || String(userRes?.user?.email || `${adminId}@admin.local`).toLowerCase();
      resolvedNama =
        resolvedNama ||
        String(userRes?.user?.user_metadata?.nama || resolvedEmail.split('@')[0] || 'Admin').trim();
    }

    await supabaseAdmin.from('ustadzah_accounts').upsert({
      id: adminId,
      nama: resolvedNama,
      email: resolvedEmail,
    });
  } catch {
    // Ignore if table not created yet; caller handles table errors cleanly
  }
}

async function saveAdminSholatWindows(
  adminId: string,
  windows: SholatWindowsMap,
  locationConfig?: PrayerLocationConfigServer | null
): Promise<{ windows: SholatWindowsMap; locationConfig: PrayerLocationConfigServer }> {
  const effectiveLoc = locationConfig || DEFAULT_PRAYER_LOCATION_SERVER;
  const normalized = locationConfig
    ? computeKemenagWindowsServer(
        getClockInfoForTzOffsetServer(effectiveLoc.tz_offset_hours).tanggal,
        effectiveLoc
      )
    : normalizeSholatWindows(windows);
  const payloadToStore = {
    ...normalized,
    _location: effectiveLoc,
  };
  const nowIso = new Date().toISOString();
  storeSholatWindows.set(adminId, payloadToStore as unknown as SholatWindowsMap);
  storeSholatLocations.set(adminId, effectiveLoc);
  storeSholatWindowsUpdatedAt.set(adminId, nowIso);

  if (supabaseAdmin) {
    await ensureUstadzahProfile(adminId);
    let tableSaved = false;
    let metaSaved = false;

    const { error: upsertErr } = await supabaseAdmin.from('admin_sholat_settings').upsert(
      {
        admin_id: adminId,
        sholat_windows: payloadToStore,
        updated_at: nowIso,
      },
      { onConflict: 'admin_id' }
    );
    if (!upsertErr) {
      tableSaved = true;
    }

    try {
      const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(adminId);
      const currentMeta = (userRes?.user?.user_metadata || {}) as Record<string, unknown>;
      const { error: metaErr } = await supabaseAdmin.auth.admin.updateUserById(adminId, {
        user_metadata: {
          ...currentMeta,
          mutabaah_sholat_windows: payloadToStore,
        },
      });
      if (!metaErr) {
        metaSaved = true;
      }
    } catch {
      // Ignore metadata fallback errors
    }

    if (!tableSaved && !metaSaved) {
      throw new Error('Gagal menyimpan pengaturan lokasi jadwal ke Supabase.');
    }
    return { windows: normalized, locationConfig: effectiveLoc };
  }

  persistLocalStore();
  return { windows: normalized, locationConfig: effectiveLoc };
}

async function getActiveSantriAdminId(
  santriId: string
): Promise<{ active: boolean; adminId: string | null }> {
  if (supabaseAdmin) {
    const { data } = await supabaseAdmin
      .from('santri_accounts')
      .select('admin_id, is_active')
      .eq('id', santriId)
      .maybeSingle();
    if (!data || !data.is_active) {
      return { active: false, adminId: null };
    }
    return { active: true, adminId: (data.admin_id as string | undefined) || null };
  }
  const found = storeSantris.find((s) => s.id === santriId && s.is_active);
  if (!found) {
    return { active: false, adminId: null };
  }
  return { active: true, adminId: found.admin_id || null };
}

function removeSantriFromLocalStore(santriId: string, adminId: string): boolean {
  const idx = storeSantris.findIndex((s) => s.id === santriId && s.admin_id === adminId);
  if (idx >= 0) {
    storeSantris.splice(idx, 1);
  }
  const removedLogIds = new Set<string>();
  for (let i = storeLogs.length - 1; i >= 0; i -= 1) {
    if (storeLogs[i].santri_id === santriId) {
      removedLogIds.add(storeLogs[i].id);
      storeLogs.splice(i, 1);
    }
  }
  for (let i = storeAudits.length - 1; i >= 0; i -= 1) {
    if (removedLogIds.has(storeAudits[i].daily_log_id)) {
      storeAudits.splice(i, 1);
    }
  }
  let removedHaid = false;
  for (let i = storeHaidPeriods.length - 1; i >= 0; i -= 1) {
    if (storeHaidPeriods[i].santri_id === santriId) {
      storeHaidPeriods.splice(i, 1);
      removedHaid = true;
    }
  }
  if (idx >= 0 || removedLogIds.size > 0 || removedHaid) {
    persistLocalStore();
    return true;
  }
  return false;
}

// ============================================================================
// EXPRESS APP & AUTH MIDDLEWARE
// ============================================================================
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const reqOrigin = String(req.headers.origin || '').trim();
  if (reqOrigin) {
    res.setHeader('Access-Control-Allow-Origin', reqOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Requested-With'
  );
  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, PATCH, DELETE, OPTIONS'
  );
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  if (req.method.toUpperCase() === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

interface AuthenticatedRequest extends Request {
  auth?: SessionPayload;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const maxAgeSec = Math.floor(SESSION_DURATION_MS / 1000);
  const encoded = encodeURIComponent(token);
  const cookie = isHttpsRequest(req)
    ? `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
    : `${SESSION_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax`;
  res.setHeader('Set-Cookie', cookie);
}

function clearSessionCookie(req: Request, res: Response) {
  const cookie = isHttpsRequest(req)
    ? `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    : `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
  res.setHeader('Set-Cookie', cookie);
}

function isValidSameOriginOrCustomHeader(req: Request): boolean {
  if (String(req.headers['x-requested-with'] || '') === 'MutabaahApp') {
    return true;
  }
  const origin = String(req.headers.origin || '');
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!origin || !expectedHost) return false;
  try {
    return new URL(origin).host === expectedHost;
  } catch {
    return false;
  }
}

function requireAuth(role?: 'ustadzah' | 'santri') {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || '';
    let token = '';
    let viaCookie = false;

    if (authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookieHeader(req.headers.cookie);
      if (cookies[SESSION_COOKIE_NAME]) {
        token = cookies[SESSION_COOKIE_NAME];
        viaCookie = true;
      }
    }

    if (!token) {
      res.status(401).json({ error: 'Sesi login diperlukan.' });
      return;
    }

    if (viaCookie && !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
      if (!isValidSameOriginOrCustomHeader(req)) {
        res.status(403).json({ error: 'Permintaan lintas-origin tidak diizinkan.' });
        return;
      }
    }

    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Sesi tidak valid atau sudah berakhir. Silakan masuk ulang.' });
      return;
    }
    if (role && payload.role !== role) {
      res.status(403).json({ error: 'Akses ditolak untuk peran akun ini.' });
      return;
    }
    req.auth = payload;
    next();
  };
}

// ============================================================================
// API ROUTES: SYSTEM & CLOCK
// ============================================================================
app.get('/api/system/status', async (_req: Request, res: Response) => {
  const wib = getWibInfo();
  let supabaseTablesReady = false;
  if (supabaseAdmin) {
    const { error } = await supabaseAdmin.from('santri_accounts').select('id').limit(1);
    supabaseTablesReady = !error;
  }
  res.json({
    tanggal_wib: wib.tanggal,
    jam_wib: wib.jam,
    iso: wib.iso,
    mode: USE_SUPABASE ? 'supabase' : 'demo',
    supabase_tables_ready: supabaseTablesReady,
    reg_code_configured: isRegCodeConfigured(),
  });
});

// ============================================================================
// API ROUTES: AUTHENTICATION (ADMIN & SANTRI)
// ============================================================================
app.post('/api/auth/ustadzah/setup-reg-code', (req: Request, res: Response) => {
  if (isRegCodeConfigured()) {
    res.status(409).json({ error: 'Kode kunci Admin sudah dikonfigurasi.' });
    return;
  }
  const code = String(req.body?.regCode || '').trim();
  if (code.length < 4) {
    res.status(400).json({ error: 'Kode kunci minimal 4 karakter.' });
    return;
  }
  claimedRegCodeHash = hashSecret(code);
  persistLocalStore();
  res.json({ ok: true });
});

app.post('/api/auth/ustadzah/register', async (req: Request, res: Response) => {
  try {
    const nama = String(req.body?.nama || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const regCode = String(req.body?.regCode || '').trim();

    if (!nama || !email || password.length < 6 || !regCode) {
      res.status(400).json({ error: 'Lengkapi nama, email, password (min 6 karakter), dan kode kunci.' });
      return;
    }

    if (!isRegCodeConfigured()) {
      res.status(400).json({
        error: 'Kode kunci Admin belum diaktifkan di server.',
      });
      return;
    }

    if (!verifyRegCode(regCode)) {
      res.status(403).json({ error: 'Kode kunci Admin tidak valid.' });
      return;
    }

    if (supabaseAdmin) {
      const { data: created, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { nama, role: 'ustadzah' },
      });
      if (authErr || !created.user) {
        const msg = authErr?.message || '';
        if (/already|registered|exists/i.test(msg)) {
          res.status(409).json({ error: 'Email admin sudah terdaftar di Supabase Auth.' });
          return;
        }
        res.status(400).json({ error: msg || 'Gagal mendaftar di Supabase Auth.' });
        return;
      }
      const { error: dbErr } = await supabaseAdmin.from('ustadzah_accounts').upsert({
        id: created.user.id,
        nama,
        email,
      });
      if (dbErr) {
        res.status(400).json({ error: 'Gagal menyimpan profil admin.' });
        return;
      }

      const token = signSessionToken({ role: 'ustadzah', id: created.user.id, nama, email });
      setSessionCookie(req, res, token);
      let supabaseAccessToken: string | undefined;
      try {
        const authClient = createSupabaseAuthClient();
        const { data: signInData } = await authClient.auth.signInWithPassword({ email, password });
        supabaseAccessToken = signInData?.session?.access_token;
      } catch {
        // Optional Realtime JWT
      }
      res.json({
        token,
        user: { role: 'ustadzah', id: created.user.id, nama, email },
        mode: 'supabase',
        ...(supabaseAccessToken ? { supabase_access_token: supabaseAccessToken } : {}),
      });
      return;
    }

    if (HAS_SUPABASE_AUTH) {
      const authClient = createSupabaseAuthClient();
      const { data: signUpData, error: signUpErr } = await authClient.auth.signUp({
        email,
        password,
        options: {
          data: { nama, role: 'ustadzah' },
        },
      });

      if (signUpErr || !signUpData.user) {
        const msg = signUpErr?.message || '';
        if (/already|registered|exists/i.test(msg)) {
          res.status(409).json({ error: 'Email admin sudah terdaftar di Supabase Auth.' });
          return;
        }
        res.status(400).json({ error: msg || 'Gagal mendaftar ke Supabase Auth.' });
        return;
      }

      // Supabase returns empty identities when email already exists with confirmation enabled
      if (Array.isArray(signUpData.user.identities) && signUpData.user.identities.length === 0) {
        res.status(409).json({ error: 'Email ini sudah terdaftar di Supabase Auth. Silakan masuk.' });
        return;
      }

      // If email confirmation is required by Supabase project settings
      if (!signUpData.session?.access_token) {
        res.status(202).json({
          requires_email_confirmation: true,
          email,
          message:
            'Akun Admin berhasil didaftarkan ke Supabase Auth. Silakan cek kotak masuk email Anda untuk konfirmasi sebelum masuk.',
        });
        return;
      }

      // Best-effort profile insert if public.ustadzah_accounts table already exists
      try {
        const authedClient = createSupabaseAuthClient(signUpData.session.access_token);
        await authedClient.from('ustadzah_accounts').upsert({
          id: signUpData.user.id,
          nama,
          email,
        });
      } catch {
        // Ignore if SQL migration hasn't been executed yet
      }

      const token = signSessionToken({
        role: 'ustadzah',
        id: signUpData.user.id,
        nama,
        email,
      });
      setSessionCookie(req, res, token);
      res.json({
        token,
        user: { role: 'ustadzah', id: signUpData.user.id, nama, email },
        mode: 'demo',
      });
      return;
    }

    if (storeAdmins.some((u) => u.email === email)) {
      res.status(409).json({ error: 'Email admin sudah terdaftar.' });
      return;
    }

    const newAdmin: StoreAdmin = {
      id: `adm-${crypto.randomUUID().slice(0, 8)}`,
      nama,
      email,
      password_hash: hashSecret(password),
      created_at: new Date().toISOString(),
    };
    storeAdmins.push(newAdmin);
    persistLocalStore();

    const token = signSessionToken({ role: 'ustadzah', id: newAdmin.id, nama: newAdmin.nama, email: newAdmin.email });
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: { role: 'ustadzah', id: newAdmin.id, nama: newAdmin.nama, email: newAdmin.email },
      mode: 'demo',
    });
  } catch {
    res.status(500).json({ error: 'Gagal memproses pendaftaran admin.' });
  }
});

app.post('/api/auth/ustadzah/login', async (req: Request, res: Response) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      res.status(400).json({ error: 'Email dan password wajib diisi.' });
      return;
    }

    if (HAS_SUPABASE_AUTH) {
      const authClient = createSupabaseAuthClient();
      const { data: authData, error: authErr } = await authClient.auth.signInWithPassword({
        email,
        password,
      });
      if (authErr || !authData.user) {
        if (authErr?.message && /confirm/i.test(authErr.message)) {
          res.status(401).json({
            error: 'Email belum diverifikasi. Silakan buka tautan verifikasi di kotak masuk email Anda.',
          });
          return;
        }
        res.status(401).json({ error: 'Email atau password Admin salah.' });
        return;
      }

      const metaNama = String(authData.user.user_metadata?.nama || '').trim();
      const metaRole = String(authData.user.user_metadata?.role || '').trim();
      const resolvedEmail = (authData.user.email || email).toLowerCase();

      if (supabaseAdmin) {
        const { data: profile } = await supabaseAdmin
          .from('ustadzah_accounts')
          .select('id, nama, email')
          .eq('id', authData.user.id)
          .maybeSingle();

        let resolvedNama = profile?.nama || metaNama;
        if (!profile) {
          if (metaRole !== 'ustadzah') {
            res.status(403).json({ error: 'Akun ini bukan akun Admin terdaftar.' });
            return;
          }
          resolvedNama = resolvedNama || resolvedEmail.split('@')[0];
          await supabaseAdmin.from('ustadzah_accounts').upsert({
            id: authData.user.id,
            nama: resolvedNama,
            email: resolvedEmail,
          });
        }

        const token = signSessionToken({
          role: 'ustadzah',
          id: authData.user.id,
          nama: resolvedNama,
          email: resolvedEmail,
        });
        setSessionCookie(req, res, token);
        res.json({
          token,
          user: { role: 'ustadzah', id: authData.user.id, nama: resolvedNama, email: resolvedEmail },
          mode: 'supabase',
          ...(authData.session?.access_token
            ? { supabase_access_token: authData.session.access_token }
            : {}),
        });
        return;
      }

      if (metaRole && metaRole !== 'ustadzah') {
        res.status(403).json({ error: 'Akun ini bukan akun Admin terdaftar.' });
        return;
      }

      const resolvedNama = metaNama || resolvedEmail.split('@')[0];
      if (authData.session?.access_token) {
        try {
          const authedClient = createSupabaseAuthClient(authData.session.access_token);
          await authedClient.from('ustadzah_accounts').upsert({
            id: authData.user.id,
            nama: resolvedNama,
            email: resolvedEmail,
          });
        } catch {
          // Ignore if SQL migration hasn't been run yet
        }
      }

      const token = signSessionToken({
        role: 'ustadzah',
        id: authData.user.id,
        nama: resolvedNama,
        email: resolvedEmail,
      });
      setSessionCookie(req, res, token);
      res.json({
        token,
        user: { role: 'ustadzah', id: authData.user.id, nama: resolvedNama, email: resolvedEmail },
        mode: 'demo',
        ...(authData.session?.access_token
          ? { supabase_access_token: authData.session.access_token }
          : {}),
      });
      return;
    }

    const found = storeAdmins.find((u) => u.email === email);
    if (!found || !verifySecret(password, found.password_hash)) {
      res.status(401).json({ error: 'Email atau password admin tidak cocok.' });
      return;
    }

    const token = signSessionToken({
      role: 'ustadzah',
      id: found.id,
      nama: found.nama,
      email: found.email,
    });
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: { role: 'ustadzah', id: found.id, nama: found.nama, email: found.email },
      mode: 'demo',
    });
  } catch {
    res.status(500).json({ error: 'Gagal memproses login admin.' });
  }
});

// Santri Login: Wajib mengetik Nama Lengkap + PIN yang sudah didaftarkan Admin
app.post('/api/auth/santri/login', async (req: Request, res: Response) => {
  try {
    const namaInput = String(req.body?.nama_lengkap || '').trim().toLowerCase();
    const pin = String(req.body?.pin || '').trim();

    if (!namaInput || !/^\d{4,6}$/.test(pin)) {
      res.status(400).json({ error: 'Masukkan nama lengkap dan PIN angka 4–6 digit.' });
      return;
    }

    const nowIso = new Date().toISOString();

    if (supabaseAdmin) {
      let candidates: Array<{
        id: string;
        admin_id?: string | null;
        nama_lengkap: string;
        kelas?: string | null;
        kamar?: string | null;
        kelas_kamar: string;
        pin_hash: string;
        is_active: boolean;
      }> | null = null;

      const namaPattern = escapeIlikeLiteral(namaInput);
      const primary = await supabaseAdmin
        .from('santri_accounts')
        .select('id, admin_id, nama_lengkap, kelas, kamar, kelas_kamar, pin_hash, is_active')
        .eq('is_active', true)
        .ilike('nama_lengkap', namaPattern);

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await supabaseAdmin
          .from('santri_accounts')
          .select('id, admin_id, nama_lengkap, kelas_kamar, pin_hash, is_active')
          .eq('is_active', true)
          .ilike('nama_lengkap', namaPattern);
        if (fallback.error) {
          res.status(401).json({ error: 'Nama santri atau PIN tidak sesuai.' });
          return;
        }
        candidates = fallback.data;
      } else if (primary.error) {
        res.status(401).json({ error: 'Nama santri atau PIN tidak sesuai.' });
        return;
      } else {
        candidates = primary.data;
      }

      if (!candidates || candidates.length === 0) {
        res.status(401).json({ error: 'Nama santri atau PIN tidak sesuai.' });
        return;
      }

      const matches = candidates.filter((s) => verifySecret(pin, s.pin_hash));
      if (matches.length === 0) {
        res.status(401).json({ error: 'Nama santri atau PIN tidak sesuai.' });
        return;
      }
      if (matches.length > 1) {
        res.status(409).json({
          error: 'Terdapat lebih dari satu akun dengan nama dan PIN yang sama. Hubungi Admin kamar Anda untuk membedakan PIN.',
        });
        return;
      }
      const matched = matches[0];
      const kk = splitKelasKamar(matched);

      await supabaseAdmin
        .from('santri_accounts')
        .update({ last_login_at: nowIso })
        .eq('id', matched.id);

      const token = signSessionToken({
        role: 'santri',
        id: matched.id,
        admin_id: matched.admin_id || undefined,
        nama: matched.nama_lengkap,
        kelas: kk.kelas,
        kamar: kk.kamar,
        kelas_kamar: kk.kelas_kamar,
      });
      setSessionCookie(req, res, token);
      res.json({
        token,
        user: {
          role: 'santri',
          id: matched.id,
          admin_id: matched.admin_id || undefined,
          nama: matched.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          kelas_kamar: kk.kelas_kamar,
        },
        mode: 'supabase',
      });
      return;
    }

    const candidates = storeSantris.filter(
      (s) => s.is_active && s.nama_lengkap.trim().toLowerCase() === namaInput
    );
    const matches = candidates.filter((s) => verifySecret(pin, s.pin_hash));

    if (matches.length === 0) {
      res.status(401).json({ error: 'Nama santri atau PIN tidak sesuai.' });
      return;
    }
    if (matches.length > 1) {
      res.status(409).json({
        error: 'Terdapat lebih dari satu akun dengan nama dan PIN yang sama. Hubungi Admin kamar Anda untuk membedakan PIN.',
      });
      return;
    }
    const matched = matches[0];

    matched.last_login_at = nowIso;
    persistLocalStore();
    const token = signSessionToken({
      role: 'santri',
      id: matched.id,
      admin_id: matched.admin_id || undefined,
      nama: matched.nama_lengkap,
      kelas: matched.kelas,
      kamar: matched.kamar,
      kelas_kamar: matched.kelas_kamar,
    });
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: {
        role: 'santri',
        id: matched.id,
        admin_id: matched.admin_id || undefined,
        nama: matched.nama_lengkap,
        kelas: matched.kelas,
        kamar: matched.kamar,
        kelas_kamar: matched.kelas_kamar,
      },
      mode: 'demo',
    });
  } catch {
    res.status(500).json({ error: 'Gagal memproses login santri.' });
  }
});

app.get('/api/auth/me', requireAuth(), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const auth = req.auth!;
    if (auth.role === 'santri') {
      if (supabaseAdmin) {
        let santri: {
          id: string;
          admin_id?: string | null;
          nama_lengkap: string;
          kelas?: string | null;
          kamar?: string | null;
          kelas_kamar: string;
          is_active: boolean;
        } | null = null;

        const primary = await supabaseAdmin
          .from('santri_accounts')
          .select('id, admin_id, nama_lengkap, kelas, kamar, kelas_kamar, is_active')
          .eq('id', auth.id)
          .maybeSingle();

        if (primary.error && isMissingColumnError(primary.error)) {
          const fallback = await supabaseAdmin
            .from('santri_accounts')
            .select('id, admin_id, nama_lengkap, kelas_kamar, is_active')
            .eq('id', auth.id)
            .maybeSingle();
          santri = fallback.data;
        } else {
          santri = primary.data;
        }

        if (!santri || !santri.is_active) {
          clearSessionCookie(req, res);
          res.status(401).json({ error: 'Akun santri tidak aktif atau tidak ditemukan.' });
          return;
        }
        const kk = splitKelasKamar(santri);
        res.json({
          user: {
            role: 'santri',
            id: santri.id,
            admin_id: santri.admin_id || undefined,
            nama: santri.nama_lengkap,
            kelas: kk.kelas,
            kamar: kk.kamar,
            kelas_kamar: kk.kelas_kamar,
          },
          mode: 'supabase',
        });
        return;
      }

      const found = storeSantris.find((s) => s.id === auth.id && s.is_active);
      if (!found) {
        clearSessionCookie(req, res);
        res.status(401).json({ error: 'Sesi santri tidak lagi aktif.' });
        return;
      }
      res.json({
        user: {
          role: 'santri',
          id: found.id,
          admin_id: found.admin_id || undefined,
          nama: found.nama_lengkap,
          kelas: found.kelas,
          kamar: found.kamar,
          kelas_kamar: found.kelas_kamar,
        },
        mode: 'demo',
      });
      return;
    }

    res.json({
      user: {
        role: 'ustadzah',
        id: auth.id,
        nama: auth.nama,
        email: auth.email,
      },
      mode: USE_SUPABASE ? 'supabase' : 'demo',
    });
  } catch {
    res.status(500).json({ error: 'Gagal memverifikasi sesi.' });
  }
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// ============================================================================
// API ROUTES: SANTRI DELTA SYNC & DAILY LOGS (SCOPED STRICTLY TO santri_id)
// ============================================================================
app.get('/api/santri/sync/delta', requireAuth('santri'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const santriId = req.auth!.id;
    const wib = getWibInfo();
    const rawScope = String(req.query.scope || 'today').trim().toLowerCase();
    const todayOnly = rawScope !== 'history';
    const rawMode = String(req.query.mode || '').trim().toLowerCase();
    const sinceParam = String(req.query.since || '').trim();
    const sinceDate = sinceParam ? new Date(sinceParam) : null;
    const hasValidSince = Boolean(sinceDate && !Number.isNaN(sinceDate.getTime()));
    const mode: 'full' | 'delta' =
      todayOnly || rawMode === 'full' || !hasValidSince ? 'full' : 'delta';
    const windowDays = Math.min(90, Math.max(7, Number(req.query.windowDays) || 30));
    const limit = todayOnly ? 1 : Math.min(150, Math.max(1, Number(req.query.limit) || 60));
    const sinceIso = hasValidSince ? sinceDate!.toISOString() : '';
    const minTanggal = shiftWibDateStr(wib.tanggal, -(windowDays - 1));

    if (supabaseAdmin) {
      let santriRow: {
        id: string;
        admin_id: string;
        uuid?: string;
        nama_lengkap: string;
        kelas?: string | null;
        kamar?: string | null;
        kelas_kamar: string;
        is_active: boolean;
        last_login_at: string | null;
        created_at: string;
        updated_at?: string;
      } | null = null;

      const sPrimary = await supabaseAdmin
        .from('santri_accounts')
        .select('id, admin_id, uuid, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at, updated_at')
        .eq('id', santriId)
        .maybeSingle();

      if (sPrimary.error && isMissingColumnError(sPrimary.error)) {
        const sFallback = await supabaseAdmin
          .from('santri_accounts')
          .select('id, admin_id, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at')
          .eq('id', santriId)
          .maybeSingle();
        santriRow = sFallback.data;
      } else {
        santriRow = sPrimary.data;
      }

      if (!santriRow || !santriRow.is_active) {
        clearSessionCookie(req, res);
        res.status(401).json({ error: 'Akun santri tidak aktif atau telah dihapus.' });
        return;
      }

      const adminId = santriRow.admin_id;
      const windowsMeta = adminId
        ? await getAdminSholatWindowsWithMeta(adminId)
        : {
            windows: computeKemenagWindowsServer(wib.tanggal, DEFAULT_PRAYER_LOCATION_SERVER),
            locationConfig: DEFAULT_PRAYER_LOCATION_SERVER,
            updatedAt: null,
          };

      const runLogQuery = async (withExtraCols: boolean) => {
        const cols = withExtraCols
          ? 'id, admin_id, uuid, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags'
          : 'id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags';
        let q = supabaseAdmin!.from('daily_logs').select(cols).eq('santri_id', santriId);
        if (todayOnly) {
          q = q.gte('tanggal', wib.tanggal).order('tanggal', { ascending: false }).limit(2);
        } else if (mode === 'delta') {
          q = q.gte('updated_at', sinceIso).order('updated_at', { ascending: true }).limit(limit);
        } else {
          q = q.gte('tanggal', minTanggal).order('tanggal', { ascending: false }).limit(limit);
        }
        return await q;
      };

      let logItems: DailyLogRow[] = [];
      const lPrimary = await runLogQuery(true);
      if (lPrimary.error && isMissingColumnError(lPrimary.error)) {
        const lFallback = await runLogQuery(false);
        if (lFallback.error) {
          res.status(500).json({ error: 'Gagal sinkronisasi laporan santri.' });
          return;
        }
        logItems = ((lFallback.data || []) as unknown as DailyLogRow[]).map((r) => ({
          ...r,
          admin_id: adminId,
          uuid: r.uuid || r.id,
        }));
      } else if (lPrimary.error) {
        res.status(500).json({ error: 'Gagal sinkronisasi laporan santri.' });
        return;
      } else {
        logItems = (lPrimary.data || []) as unknown as DailyLogRow[];
      }

      let haidPeriods: HaidPeriodRow[] = [];
      let haidQ = supabaseAdmin
        .from('santri_haid_periods')
        .select(HAID_SELECT_COLS)
        .eq('santri_id', santriId);
      if (todayOnly) {
        haidQ = haidQ
          .or(`status.eq.active,end_date.gte.${wib.tanggal}`)
          .order('start_date', { ascending: false })
          .limit(3);
      } else if (mode === 'delta') {
        haidQ = haidQ.gte('updated_at', sinceIso).order('updated_at', { ascending: true }).limit(60);
      } else {
        haidQ = haidQ.order('start_date', { ascending: false }).limit(60);
      }
      const haidRes = await haidQ;
      if (!haidRes.error && Array.isArray(haidRes.data)) {
        haidPeriods = (haidRes.data as unknown as HaidPeriodRow[]).filter(
          (h) => !todayOnly || h.status !== 'cancelled'
        );
      }

      const kk = splitKelasKamar(santriRow);
      const nowMs = new Date(wib.iso).getTime();
      let latestMs = 0;
      const tsList: string[] = [
        ...(santriRow.updated_at ? [santriRow.updated_at] : []),
        ...(windowsMeta.updatedAt ? [windowsMeta.updatedAt] : []),
        ...logItems.map((l) => l.updated_at),
        ...haidPeriods.map((h) => h.updated_at),
      ];
      for (const ts of tsList) {
        const ms = new Date(ts).getTime();
        if (!Number.isNaN(ms) && ms > latestMs) latestMs = ms;
      }
      const deltaCursor = latestMs > 0 && latestMs <= nowMs ? new Date(latestMs).toISOString() : wib.iso;

      res.json({
        mode,
        scope: todayOnly ? 'today' : 'history',
        server_now_iso: wib.iso,
        tanggal_wib_hari_ini: wib.tanggal,
        jam_wib: wib.jam,
        wib_minutes: wib.totalMinutes,
        delta_cursor: deltaCursor,
        admin_id: adminId || null,
        santri: {
          id: santriRow.id,
          admin_id: adminId,
          uuid: santriRow.uuid || santriRow.id,
          nama_lengkap: santriRow.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          kelas_kamar: kk.kelas_kamar,
          is_active: santriRow.is_active,
          last_login_at: santriRow.last_login_at,
          created_at: santriRow.created_at,
          updated_at: santriRow.updated_at || santriRow.created_at,
        },
        log_items: logItems,
        haid_periods: haidPeriods,
        sholat_windows: windowsMeta.windows,
        sholat_windows_updated_at: windowsMeta.updatedAt,
        location_config: windowsMeta.locationConfig,
      });
      return;
    }

    const santri = storeSantris.find((s) => s.id === santriId && s.is_active);
    if (!santri) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Akun santri tidak aktif atau telah dihapus.' });
      return;
    }
    const windowsMeta = santri.admin_id
      ? await getAdminSholatWindowsWithMeta(santri.admin_id)
      : {
          windows: computeKemenagWindowsServer(wib.tanggal, DEFAULT_PRAYER_LOCATION_SERVER),
          locationConfig: DEFAULT_PRAYER_LOCATION_SERVER,
          updatedAt: null,
        };
    const logItems = storeLogs
      .filter((l) =>
        l.santri_id === santriId &&
        (todayOnly
          ? l.tanggal === wib.tanggal
          : mode === 'delta'
            ? l.updated_at >= sinceIso
            : l.tanggal >= minTanggal)
      )
      .sort((a, b) =>
        mode === 'delta' ? a.updated_at.localeCompare(b.updated_at) : b.tanggal.localeCompare(a.tanggal)
      )
      .slice(0, limit);
    const haidPeriods = storeHaidPeriods
      .filter((h) => {
        if (h.santri_id !== santriId) return false;
        if (todayOnly) {
          return h.status === 'active' || (h.status === 'completed' && h.end_date === wib.tanggal);
        }
        return mode === 'delta' ? h.updated_at >= sinceIso : true;
      })
      .sort((a, b) => b.start_date.localeCompare(a.start_date))
      .slice(0, todayOnly ? 3 : 60);

    res.json({
      mode,
      scope: todayOnly ? 'today' : 'history',
      server_now_iso: wib.iso,
      tanggal_wib_hari_ini: wib.tanggal,
      jam_wib: wib.jam,
      wib_minutes: wib.totalMinutes,
      delta_cursor: wib.iso,
      admin_id: santri.admin_id || null,
      santri: {
        id: santri.id,
        admin_id: santri.admin_id,
        uuid: santri.uuid || santri.id,
        nama_lengkap: santri.nama_lengkap,
        kelas: santri.kelas,
        kamar: santri.kamar,
        kelas_kamar: santri.kelas_kamar,
        is_active: santri.is_active,
        last_login_at: santri.last_login_at,
        created_at: santri.created_at,
        updated_at: santri.updated_at || santri.created_at,
      },
      log_items: logItems,
      haid_periods: haidPeriods,
      sholat_windows: windowsMeta.windows,
      sholat_windows_updated_at: windowsMeta.updatedAt,
      location_config: windowsMeta.locationConfig,
    });
  } catch {
    res.status(500).json({ error: 'Gagal melakukan sinkronisasi data santri.' });
  }
});

app.get('/api/santri/today', requireAuth('santri'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const wib = getWibInfo();
    const santriId = req.auth!.id;

    if (supabaseAdmin) {
      const { data: sData } = await supabaseAdmin
        .from('santri_accounts')
        .select('admin_id, is_active')
        .eq('id', santriId)
        .maybeSingle();

      if (!sData || !sData.is_active) {
        clearSessionCookie(req, res);
        res.status(401).json({ error: 'Akun santri tidak aktif atau telah dihapus.' });
        return;
      }

      const { data: logRow, error } = await supabaseAdmin
        .from('daily_logs')
        .select('id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
        .eq('santri_id', santriId)
        .eq('tanggal', wib.tanggal)
        .maybeSingle();

      if (error) {
        res.status(500).json({ error: 'Gagal memuat laporan hari ini.' });
        return;
      }

      let haidPeriods: HaidPeriodRow[] = [];
      const haidRes = await supabaseAdmin
        .from('santri_haid_periods')
        .select(HAID_SELECT_COLS)
        .eq('santri_id', santriId)
        .or(`status.eq.active,end_date.eq.${wib.tanggal}`)
        .order('start_date', { ascending: false })
        .limit(3);
      if (!haidRes.error && Array.isArray(haidRes.data)) {
        haidPeriods = (haidRes.data as unknown as HaidPeriodRow[]).filter(
          (h) => h.status !== 'cancelled'
        );
      }

      const adminId = sData.admin_id as string | undefined;
      const windowsMeta = adminId
        ? await getAdminSholatWindowsWithMeta(adminId)
        : {
            windows: computeKemenagWindowsServer(wib.tanggal, DEFAULT_PRAYER_LOCATION_SERVER),
            locationConfig: DEFAULT_PRAYER_LOCATION_SERVER,
            updatedAt: null,
          };

      res.json({
        tanggal_wib: wib.tanggal,
        jam_wib: wib.jam,
        wib_minutes: wib.totalMinutes,
        server_now_iso: wib.iso,
        admin_id: adminId || null,
        sholat_windows: windowsMeta.windows,
        location_config: windowsMeta.locationConfig,
        log: (logRow as DailyLogRow | null) || null,
        haid_periods: haidPeriods,
      });
      return;
    }

    const santri = storeSantris.find((s) => s.id === santriId && s.is_active);
    if (!santri) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Akun santri tidak aktif atau telah dihapus.' });
      return;
    }
    const windowsMeta = santri.admin_id
      ? await getAdminSholatWindowsWithMeta(santri.admin_id)
      : {
          windows: computeKemenagWindowsServer(wib.tanggal, DEFAULT_PRAYER_LOCATION_SERVER),
          locationConfig: DEFAULT_PRAYER_LOCATION_SERVER,
          updatedAt: null,
        };
    const logRow = storeLogs.find((l) => l.santri_id === santriId && l.tanggal === wib.tanggal) || null;
    const haidPeriods = storeHaidPeriods
      .filter(
        (h) =>
          h.santri_id === santriId &&
          (h.status === 'active' || (h.status === 'completed' && h.end_date === wib.tanggal))
      )
      .sort((a, b) => b.start_date.localeCompare(a.start_date))
      .slice(0, 3);
    res.json({
      tanggal_wib: wib.tanggal,
      jam_wib: wib.jam,
      wib_minutes: wib.totalMinutes,
      server_now_iso: wib.iso,
      admin_id: santri.admin_id || null,
      sholat_windows: windowsMeta.windows,
      location_config: windowsMeta.locationConfig,
      log: logRow,
      haid_periods: haidPeriods,
    });
  } catch {
    res.status(500).json({ error: 'Terjadi kesalahan saat memuat laporan.' });
  }
});

app.get('/api/santri/history', requireAuth('santri'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const santriId = req.auth!.id;
    const limit = Math.min(Number(req.query.limit) || 14, 30);

    const santriState = await getActiveSantriAdminId(santriId);
    if (!santriState.active) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Akun santri tidak aktif atau telah dihapus.' });
      return;
    }

    if (supabaseAdmin) {
      const { data, error } = await supabaseAdmin
        .from('daily_logs')
        .select('id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
        .eq('santri_id', santriId)
        .order('tanggal', { ascending: false })
        .limit(limit);

      if (error) {
        res.status(500).json({ error: 'Gagal memuat riwayat santri.' });
        return;
      }
      res.json({ items: (data || []) as DailyLogRow[] });
      return;
    }

    const items = storeLogs
      .filter((l) => l.santri_id === santriId)
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal))
      .slice(0, limit);

    res.json({ items });
  } catch {
    res.status(500).json({ error: 'Gagal memuat riwayat.' });
  }
});

app.put('/api/santri/daily-log', requireAuth('santri'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const santriId = req.auth!.id;
    const now = new Date();
    const wib = getWibInfo(now);

    const santriState = await getActiveSantriAdminId(santriId);
    if (!santriState.active) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Akun santri tidak aktif atau telah dihapus.' });
      return;
    }

    const adminWinMeta = santriState.adminId
      ? await getAdminSholatWindowsWithMeta(santriState.adminId)
      : {
          windows: computeKemenagWindowsServer(wib.tanggal, DEFAULT_PRAYER_LOCATION_SERVER),
          locationConfig: DEFAULT_PRAYER_LOCATION_SERVER,
          updatedAt: null,
        };
    const adminScheduleMode: 'pesantren' | 'daerah' =
      adminWinMeta.locationConfig.schedule_mode === 'daerah' ? 'daerah' : 'pesantren';
    const deviceLoc =
      adminScheduleMode === 'daerah'
        ? sanitizePrayerLocationServer(req.body?.location_config)
        : null;
    const effectiveLoc = deviceLoc || adminWinMeta.locationConfig;
    const locationSource: 'gps' | 'city' | 'pesantren' =
      adminScheduleMode === 'pesantren' || !deviceLoc
        ? 'pesantren'
        : deviceLoc.source === 'gps'
          ? 'gps'
          : 'city';
    const localClock = getClockInfoForTzOffsetServer(effectiveLoc.tz_offset_hours, now);
    const tzLabel = formatTzLabelServer(effectiveLoc.tz_offset_hours);
    const sholatWindows = computeKemenagWindowsServer(localClock.tanggal, effectiveLoc);

    const clientUuid = normalizeUuid(req.body?.uuid || req.body?.client_mutation_id);
    const incomingSholat = (req.body?.sholat_statuses || {}) as Partial<Record<SholatKey, SholatStatus>>;

    let existing: DailyLogRow | null = null;
    let recentLogs: DailyLogRow[] = [];
    if (supabaseAdmin) {
      const { data } = await supabaseAdmin
        .from('daily_logs')
        .select('id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
        .eq('santri_id', santriId)
        .eq('tanggal', localClock.tanggal)
        .maybeSingle();
      existing = (data as DailyLogRow | null) || null;

      if (adminScheduleMode === 'daerah' && !existing) {
        const recentRes = await supabaseAdmin
          .from('daily_logs')
          .select('id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
          .eq('santri_id', santriId)
          .order('tanggal', { ascending: false })
          .limit(2);
        recentLogs = (recentRes.data as DailyLogRow[] | null) || [];
      }
    } else {
      existing = storeLogs.find((l) => l.santri_id === santriId && l.tanggal === localClock.tanggal) || null;
      if (adminScheduleMode === 'daerah' && !existing) {
        recentLogs = storeLogs
          .filter((l) => l.santri_id === santriId)
          .sort((a, b) => b.tanggal.localeCompare(a.tanggal))
          .slice(0, 2);
      }
    }

    // Hybrid Anti-Cheat Layers (Mode Luar Daerah / Liburan)
    let locationChangeAnomalyFlag: string | null = null;
    if (adminScheduleMode === 'daerah') {
      if (existing) {
        const prevDayLoc = extractSlotLocationServer(existing.sholat_data);
        if (prevDayLoc) {
          const movedTooFarSameDay =
            effectiveLoc.tz_offset_hours !== prevDayLoc.tz_offset_hours ||
            distanceKmServer(
              effectiveLoc.latitude,
              effectiveLoc.longitude,
              prevDayLoc.latitude,
              prevDayLoc.longitude
            ) > 50;
          if (movedTooFarSameDay) {
            res.status(400).json({
              error: `Lokasi laporan hari ini sudah terkunci di ${prevDayLoc.city_name} (${formatTzLabelServer(prevDayLoc.tz_offset_hours)}). Perubahan lokasi baru berlaku besok.`,
            });
            return;
          }
        }
      } else if (recentLogs.length > 0) {
        const latestRecent = recentLogs[0];
        const latestUpdatedMs = new Date(latestRecent.updated_at || latestRecent.submitted_at || 0).getTime();
        const within24Hours =
          !Number.isNaN(latestUpdatedMs) && now.getTime() - latestUpdatedMs < 24 * 3_600_000;
        const prevLoc = within24Hours ? extractSlotLocationServer(latestRecent.sholat_data) : null;
        if (prevLoc) {
          const changedRegion =
            effectiveLoc.tz_offset_hours !== prevLoc.tz_offset_hours ||
            distanceKmServer(
              effectiveLoc.latitude,
              effectiveLoc.longitude,
              prevLoc.latitude,
              prevLoc.longitude
            ) > 80;
          if (changedRegion) {
            if (locationSource === 'city') {
              res.status(400).json({
                error:
                  'Perubahan kota manual dibatasi 1x per 24 jam. Gunakan deteksi GPS asli jika Anda sedang berpindah daerah.',
              });
              return;
            }
            if (locationSource === 'gps') {
              locationChangeAnomalyFlag = `Perlu Dicek: Perubahan Lokasi (${prevLoc.city_name} ${formatTzLabelServer(prevLoc.tz_offset_hours)} → ${effectiveLoc.city_name} ${tzLabel})`;
            }
          }
        }
      }
    }

    const slotLocationStamp = {
      city_name: effectiveLoc.city_name,
      tz_offset_hours: effectiveLoc.tz_offset_hours,
      latitude: effectiveLoc.latitude,
      longitude: effectiveLoc.longitude,
      location_source: locationSource,
    };

    if (!existing) {
      const sholatData: SholatDataMap = {};
      for (const k of SHOLAT_KEYS) {
        const status = incomingSholat[k];
        if (status && VALID_SHOLAT_STATUSES.has(status)) {
          const win = sholatWindows[k];
          if (localClock.totalMinutes < win.startMinutes) {
            res.status(400).json({
              error: `Belum waktunya melapor Sholat ${SHOLAT_LABELS[k]}. Rentang waktu melapor (${effectiveLoc.city_name}): ${formatMinutesToHHMM(win.startMinutes)} – ${formatMinutesToHHMM(win.endMinutes)} ${tzLabel}.`,
            });
            return;
          }
          if (localClock.totalMinutes > win.endMinutes) {
            res.status(400).json({
              error: `Waktu melapor Sholat ${SHOLAT_LABELS[k]} sudah habis (batas ${formatMinutesToHHMM(win.endMinutes)} ${tzLabel}) dan tercatat Tidak Melapor.`,
            });
            return;
          }
          sholatData[k] = {
            status,
            reported_at: wib.iso,
            is_late_report: false,
            ...slotLocationStamp,
          };
        }
      }

      if (Object.keys(sholatData).length === 0) {
        res.status(400).json({ error: 'Pilih minimal satu waktu sholat yang sedang dibuka (Jamaah atau Munfarid).' });
        return;
      }

      const newLog: DailyLogRow = {
        id: crypto.randomUUID(),
        admin_id: santriState.adminId || undefined,
        uuid: clientUuid || crypto.randomUUID(),
        santri_id: santriId,
        tanggal: localClock.tanggal,
        sholat_data: sholatData,
        submitted_at: wib.iso,
        updated_at: wib.iso,
        edit_count: 0,
        anomaly_flags: [],
      };
      const baseFlags = computeAnomalyFlags(newLog);
      newLog.anomaly_flags = locationChangeAnomalyFlag
        ? [...baseFlags, locationChangeAnomalyFlag]
        : baseFlags;

      if (supabaseAdmin) {
        const baseNewLog = {
          santri_id: newLog.santri_id,
          tanggal: newLog.tanggal,
          sholat_data: newLog.sholat_data,
          submitted_at: newLog.submitted_at,
          updated_at: newLog.updated_at,
          edit_count: 0,
          anomaly_flags: newLog.anomaly_flags,
        };
        const primaryIns = await supabaseAdmin
          .from('daily_logs')
          .upsert(
            {
              ...baseNewLog,
              ...(santriState.adminId ? { admin_id: santriState.adminId } : {}),
              ...(clientUuid ? { uuid: clientUuid } : {}),
            },
            { onConflict: 'santri_id,tanggal' }
          )
          .select('id, admin_id, uuid, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
          .single();

        let savedInserted = primaryIns.data as DailyLogRow | null;
        if (primaryIns.error && isMissingColumnError(primaryIns.error)) {
          const fallbackIns = await supabaseAdmin
            .from('daily_logs')
            .upsert(baseNewLog, { onConflict: 'santri_id,tanggal' })
            .select('id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
            .single();
          if (fallbackIns.error || !fallbackIns.data) {
            res.status(500).json({ error: 'Gagal menyimpan laporan sholat.' });
            return;
          }
          savedInserted = fallbackIns.data as DailyLogRow;
        } else if (primaryIns.error || !savedInserted) {
          res.status(500).json({ error: 'Gagal menyimpan laporan sholat.' });
          return;
        }

        res.json({
          log: {
            ...savedInserted,
            admin_id: savedInserted.admin_id || santriState.adminId || undefined,
            uuid: savedInserted.uuid || savedInserted.id,
          },
          server_now_iso: wib.iso,
          sholat_windows: sholatWindows,
          location_config: adminWinMeta.locationConfig,
        });
        return;
      }

      storeLogs.push(newLog);
      persistLocalStore();
      res.json({
        log: newLog,
        server_now_iso: wib.iso,
        sholat_windows: sholatWindows,
        location_config: adminWinMeta.locationConfig,
      });
      return;
    }

    // Existing log update: allow unfilled slots strictly within their window, disallow editing already-reported slots (1x only)
    const auditEntries: Omit<AuditHistoryItem, 'id'>[] = [];
    const nextSholatData: SholatDataMap = { ...existing.sholat_data };
    let hasChanges = false;

    for (const k of SHOLAT_KEYS) {
      const incoming = incomingSholat[k];
      const prevSlot = existing.sholat_data[k];
      const win = sholatWindows[k];

      if (!prevSlot && incoming && VALID_SHOLAT_STATUSES.has(incoming)) {
        if (localClock.totalMinutes < win.startMinutes) {
          res.status(400).json({
            error: `Belum waktunya melapor Sholat ${SHOLAT_LABELS[k]}. Rentang waktu melapor (${effectiveLoc.city_name}): ${formatMinutesToHHMM(win.startMinutes)} – ${formatMinutesToHHMM(win.endMinutes)} ${tzLabel}.`,
          });
          return;
        }
        if (localClock.totalMinutes > win.endMinutes) {
          res.status(400).json({
            error: `Waktu melapor Sholat ${SHOLAT_LABELS[k]} sudah habis (batas ${formatMinutesToHHMM(win.endMinutes)} ${tzLabel}) dan tercatat Tidak Melapor.`,
          });
          return;
        }
        nextSholatData[k] = {
          status: incoming,
          reported_at: wib.iso,
          is_late_report: false,
          ...slotLocationStamp,
        };
        hasChanges = true;
      } else if (prevSlot && incoming && VALID_SHOLAT_STATUSES.has(incoming) && incoming !== prevSlot.status) {
        res.status(403).json({
          error: `Laporan Sholat ${SHOLAT_LABELS[k]} sudah dikirim dan hanya dapat dilaporkan satu kali.`,
        });
        return;
      }
    }

    if (!hasChanges) {
      res.json({
        log: {
          ...existing,
          admin_id: existing.admin_id || santriState.adminId || undefined,
          uuid: existing.uuid || existing.id,
        },
        server_now_iso: wib.iso,
        sholat_windows: sholatWindows,
        location_config: adminWinMeta.locationConfig,
      });
      return;
    }

    const updatedEditCount = existing.edit_count + (auditEntries.length > 0 ? 1 : 0);
    const preservedLocationFlags = (existing.anomaly_flags || []).filter((f) =>
      f.includes('Perubahan Lokasi')
    );
    const updatedLog: DailyLogRow = {
      ...existing,
      admin_id: existing.admin_id || santriState.adminId || undefined,
      uuid: existing.uuid || existing.id,
      sholat_data: nextSholatData,
      updated_at: wib.iso,
      edit_count: updatedEditCount,
      anomaly_flags: [],
    };
    updatedLog.anomaly_flags = Array.from(
      new Set([...computeAnomalyFlags(updatedLog), ...preservedLocationFlags])
    );

    if (supabaseAdmin) {
      const primaryUpd = await supabaseAdmin
        .from('daily_logs')
        .update({
          sholat_data: updatedLog.sholat_data,
          updated_at: updatedLog.updated_at,
          edit_count: updatedLog.edit_count,
          anomaly_flags: updatedLog.anomaly_flags,
        })
        .eq('id', existing.id)
        .eq('santri_id', santriId)
        .select('id, admin_id, uuid, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
        .single();

      let savedUpdated = primaryUpd.data as DailyLogRow | null;
      if (primaryUpd.error && isMissingColumnError(primaryUpd.error)) {
        const fallbackUpd = await supabaseAdmin
          .from('daily_logs')
          .update({
            sholat_data: updatedLog.sholat_data,
            updated_at: updatedLog.updated_at,
            edit_count: updatedLog.edit_count,
            anomaly_flags: updatedLog.anomaly_flags,
          })
          .eq('id', existing.id)
          .eq('santri_id', santriId)
          .select('id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
          .single();
        if (fallbackUpd.error || !fallbackUpd.data) {
          res.status(500).json({ error: 'Gagal memperbarui laporan.' });
          return;
        }
        savedUpdated = fallbackUpd.data as DailyLogRow;
      } else if (primaryUpd.error || !savedUpdated) {
        res.status(500).json({ error: 'Gagal memperbarui laporan.' });
        return;
      }

      if (auditEntries.length > 0) {
        await supabaseAdmin.from('log_audit_history').insert(auditEntries);
      }

      res.json({
        log: {
          ...savedUpdated,
          admin_id: savedUpdated.admin_id || santriState.adminId || undefined,
          uuid: savedUpdated.uuid || savedUpdated.id,
        },
        server_now_iso: wib.iso,
        sholat_windows: sholatWindows,
        location_config: adminWinMeta.locationConfig,
      });
      return;
    }

    const idx = storeLogs.findIndex((l) => l.id === existing!.id);
    if (idx >= 0) storeLogs[idx] = updatedLog;
    for (const a of auditEntries) {
      storeAudits.push({ id: `aud-${crypto.randomUUID().slice(0, 8)}`, ...a });
    }
    persistLocalStore();
    res.json({
      log: updatedLog,
      server_now_iso: wib.iso,
      sholat_windows: sholatWindows,
      location_config: adminWinMeta.locationConfig,
    });
  } catch {
    res.status(500).json({ error: 'Gagal memproses laporan sholat.' });
  }
});

// ============================================================================
// API ROUTES: ADMIN DELTA SYNC, AUDIT TRAIL & SANTRI MANAGEMENT (PER-ADMIN ISOLATION)
// ============================================================================
app.get('/api/ustadzah/sync/delta', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const wib = getWibInfo();
    const rawMode = String(req.query.mode || '').trim().toLowerCase();
    const sinceParam = String(req.query.since || '').trim();
    const sinceDate = sinceParam ? new Date(sinceParam) : null;
    const hasValidSince = Boolean(sinceDate && !Number.isNaN(sinceDate.getTime()));
    const mode: 'full' | 'delta' = rawMode === 'full' || !hasValidSince ? 'full' : 'delta';
    const windowDays = Math.min(90, Math.max(7, Number(req.query.windowDays) || 45));
    const limit = Math.min(250, Math.max(1, Number(req.query.limit) || 180));
    const sinceIso = hasValidSince ? sinceDate!.toISOString() : '';
    const minTanggal = shiftWibDateStr(wib.tanggal, -(windowDays - 1));

    const windowsMeta = await getAdminSholatWindowsWithMeta(adminId);

    if (supabaseAdmin) {
      type RawSantriDeltaRow = {
        id: string;
        admin_id: string;
        uuid?: string | null;
        nama_lengkap: string;
        kelas?: string | null;
        kamar?: string | null;
        kelas_kamar: string;
        pin_encrypted?: string | null;
        parent_pin_hash?: string | null;
        is_active: boolean;
        last_login_at: string | null;
        created_at: string;
        updated_at?: string | null;
      };

      const runSantriQuery = async (withUpdatedCol: boolean) => {
        const cols = withUpdatedCol
          ? 'id, admin_id, uuid, nama_lengkap, kelas, kamar, kelas_kamar, pin_encrypted, parent_pin_hash, is_active, last_login_at, created_at, updated_at'
          : 'id, admin_id, nama_lengkap, kelas_kamar, parent_pin_hash, is_active, last_login_at, created_at';
        let q = supabaseAdmin!.from('santri_accounts').select(cols).eq('admin_id', adminId);
        if (withUpdatedCol && mode === 'delta') {
          q = q.gte('updated_at', sinceIso).order('updated_at', { ascending: true }).limit(limit);
        } else {
          q = q.order('nama_lengkap', { ascending: true }).limit(500);
        }
        return await q;
      };

      let santriRaw: RawSantriDeltaRow[] = [];
      let santriHasUpdatedCol = true;
      const sPrimary = await runSantriQuery(true);
      if (sPrimary.error && isMissingColumnError(sPrimary.error)) {
        santriHasUpdatedCol = false;
        const sFallback = await runSantriQuery(false);
        if (sFallback.error) {
          res.status(500).json({ error: 'Gagal sinkronisasi data santri.' });
          return;
        }
        santriRaw = (sFallback.data || []) as unknown as RawSantriDeltaRow[];
      } else if (sPrimary.error) {
        res.status(500).json({ error: 'Gagal sinkronisasi data santri.' });
        return;
      } else {
        santriRaw = (sPrimary.data || []) as unknown as RawSantriDeltaRow[];
      }

      const santriItems: SantriAccountRow[] = santriRaw.map((row) => {
        const kk = splitKelasKamar(row);
        const enc = row.pin_encrypted || (row.parent_pin_hash?.startsWith('encv1:') ? row.parent_pin_hash : null);
        return {
          id: row.id,
          admin_id: row.admin_id,
          uuid: row.uuid || row.id,
          nama_lengkap: row.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          kelas_kamar: kk.kelas_kamar,
          has_credential_pin: Boolean(decryptCredentialPin(enc)),
          is_active: row.is_active,
          last_login_at: row.last_login_at,
          created_at: row.created_at,
          updated_at: row.updated_at || row.created_at,
        };
      });

      const runLogsByAdmin = async () => {
        let q = supabaseAdmin!
          .from('daily_logs')
          .select('id, admin_id, uuid, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
          .eq('admin_id', adminId);
        if (mode === 'delta') {
          q = q.gte('updated_at', sinceIso).order('updated_at', { ascending: true }).limit(limit);
        } else {
          q = q.gte('tanggal', minTanggal).order('tanggal', { ascending: false }).limit(500);
        }
        return await q;
      };

      let logItems: DailyLogRow[] = [];
      const lPrimary = await runLogsByAdmin();
      if (lPrimary.error && isMissingColumnError(lPrimary.error)) {
        let ownedIds: string[] = [];
        if (santriHasUpdatedCol && mode === 'delta') {
          const { data: idRows } = await supabaseAdmin
            .from('santri_accounts')
            .select('id')
            .eq('admin_id', adminId);
          ownedIds = (idRows || []).map((r) => String(r.id));
        } else {
          ownedIds = santriItems.map((s) => s.id);
        }

        if (ownedIds.length > 0) {
          let lq = supabaseAdmin
            .from('daily_logs')
            .select('id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
            .in('santri_id', ownedIds);
          if (mode === 'delta') {
            lq = lq.gte('updated_at', sinceIso).order('updated_at', { ascending: true }).limit(limit);
          } else {
            lq = lq.gte('tanggal', minTanggal).order('tanggal', { ascending: false }).limit(500);
          }
          const lFallback = await lq;
          if (lFallback.error) {
            res.status(500).json({ error: 'Gagal sinkronisasi laporan harian.' });
            return;
          }
          logItems = ((lFallback.data || []) as DailyLogRow[]).map((r) => ({
            ...r,
            admin_id: adminId,
            uuid: r.uuid || r.id,
          }));
        }
      } else if (lPrimary.error) {
        res.status(500).json({ error: 'Gagal sinkronisasi laporan harian.' });
        return;
      } else {
        logItems = (lPrimary.data || []) as DailyLogRow[];
      }

      let haidPeriods: HaidPeriodRow[] = [];
      let haidQ = supabaseAdmin
        .from('santri_haid_periods')
        .select(HAID_SELECT_COLS)
        .eq('admin_id', adminId);
      if (mode === 'delta') {
        haidQ = haidQ.gte('updated_at', sinceIso).order('updated_at', { ascending: true }).limit(limit);
      } else {
        haidQ = haidQ.order('start_date', { ascending: false }).limit(500);
      }
      const haidRes = await haidQ;
      if (!haidRes.error && Array.isArray(haidRes.data)) {
        haidPeriods = haidRes.data as unknown as HaidPeriodRow[];
      }

      const nowMs = new Date(wib.iso).getTime();
      let latestMs = 0;
      const tsList: string[] = [
        ...(windowsMeta.updatedAt ? [windowsMeta.updatedAt] : []),
        ...santriItems.map((s) => s.updated_at || s.created_at),
        ...logItems.map((l) => l.updated_at),
        ...haidPeriods.map((h) => h.updated_at),
      ];
      for (const ts of tsList) {
        const ms = new Date(ts).getTime();
        if (!Number.isNaN(ms) && ms > latestMs) latestMs = ms;
      }
      const deltaCursor = latestMs > 0 && latestMs <= nowMs ? new Date(latestMs).toISOString() : wib.iso;

      res.json({
        mode,
        server_now_iso: wib.iso,
        tanggal_wib_hari_ini: wib.tanggal,
        delta_cursor: deltaCursor,
        santri_items: santriItems,
        log_items: logItems,
        haid_periods: haidPeriods,
        sholat_windows: windowsMeta.windows,
        location_config: windowsMeta.locationConfig,
        sholat_windows_updated_at: windowsMeta.updatedAt,
        ...(mode === 'full'
          ? {
              all_santri_ids: santriItems.map((s) => s.id),
              active_santri_ids: santriItems.filter((s) => s.is_active).map((s) => s.id),
            }
          : {}),
      });
      return;
    }

    const ownedSantri = storeSantris.filter((s) => s.admin_id === adminId);
    const ownedSet = new Set(ownedSantri.map((s) => s.id));
    const santriItems: SantriAccountRow[] = ownedSantri
      .filter((s) => mode === 'full' || (s.updated_at || s.created_at) >= sinceIso)
      .map((s) => ({
        id: s.id,
        admin_id: s.admin_id,
        uuid: s.uuid || s.id,
        nama_lengkap: s.nama_lengkap,
        kelas: s.kelas,
        kamar: s.kamar,
        kelas_kamar: s.kelas_kamar,
        has_credential_pin: Boolean(decryptCredentialPin(s.pin_encrypted)),
        is_active: s.is_active,
        last_login_at: s.last_login_at,
        created_at: s.created_at,
        updated_at: s.updated_at || s.created_at,
      }));
    const logItems = storeLogs
      .filter(
        (l) =>
          ownedSet.has(l.santri_id) &&
          (mode === 'delta' ? l.updated_at >= sinceIso : l.tanggal >= minTanggal)
      )
      .slice(0, mode === 'delta' ? limit : 500);
    const haidPeriods = storeHaidPeriods
      .filter(
        (h) =>
          h.admin_id === adminId &&
          (mode === 'delta' ? h.updated_at >= sinceIso : true)
      )
      .sort((a, b) => b.start_date.localeCompare(a.start_date))
      .slice(0, 500);

    res.json({
      mode,
      server_now_iso: wib.iso,
      tanggal_wib_hari_ini: wib.tanggal,
      delta_cursor: wib.iso,
      santri_items: santriItems,
      log_items: logItems,
      haid_periods: haidPeriods,
      sholat_windows: windowsMeta.windows,
      location_config: windowsMeta.locationConfig,
      sholat_windows_updated_at: windowsMeta.updatedAt,
      ...(mode === 'full'
        ? {
            all_santri_ids: ownedSantri.map((s) => s.id),
            active_santri_ids: ownedSantri.filter((s) => s.is_active).map((s) => s.id),
          }
        : {}),
    });
  } catch {
    res.status(500).json({ error: 'Gagal sinkronisasi delta Admin.' });
  }
});
app.get('/api/ustadzah/sholat-windows', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const meta = await getAdminSholatWindowsWithMeta(adminId);
    res.json({ sholat_windows: meta.windows, location_config: meta.locationConfig });
  } catch {
    res.status(500).json({ error: 'Gagal memuat jadwal batas waktu laporan.' });
  }
});

app.put('/api/ustadzah/sholat-windows', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    if (req.body?.location_config) {
      const sanitizedLoc = sanitizePrayerLocationServer(req.body.location_config);
      if (!sanitizedLoc) {
        res.status(400).json({
          error: 'Data lokasi tidak valid. Pastikan koordinat dan zona waktu Indonesia benar.',
        });
        return;
      }
      const localClock = getClockInfoForTzOffsetServer(sanitizedLoc.tz_offset_hours);
      const computedWindows = computeKemenagWindowsServer(localClock.tanggal, sanitizedLoc);
      const saved = await saveAdminSholatWindows(adminId, computedWindows, sanitizedLoc);
      res.json({ sholat_windows: saved.windows, location_config: saved.locationConfig });
      return;
    }

    const sanitized = sanitizeSholatWindowsStrict(req.body?.sholat_windows);
    if (!sanitized) {
      res.status(400).json({
        error: 'Jadwal tidak valid. Pastikan lokasi atau jam sholat valid.',
      });
      return;
    }
    const existingMeta = await getAdminSholatWindowsWithMeta(adminId);
    const saved = await saveAdminSholatWindows(adminId, sanitized, existingMeta.locationConfig);
    res.json({ sholat_windows: saved.windows, location_config: saved.locationConfig });
  } catch {
    res.status(500).json({ error: 'Gagal menyimpan pengaturan jadwal laporan.' });
  }
});

app.get('/api/ustadzah/logs/month', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const wib = getWibInfo();
    const [wibYearStr, wibMonthStr] = wib.tanggal.split('-');
    const year = Number(req.query.year) || Number(wibYearStr);
    const month = Number(req.query.month) || Number(wibMonthStr);

    if (!Number.isInteger(year) || year < 2020 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      res.status(400).json({ error: 'Parameter bulan atau tahun tidak valid.' });
      return;
    }

    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const mm = String(month).padStart(2, '0');
    const startDate = `${year}-${mm}-01`;
    const endDate = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;

    let ownedSantriIds: string[] = [];
    let monthLogs: { tanggal: string; santri_id: string; anomaly_flags: string[] }[] = [];

    if (supabaseAdmin) {
      const { data: sRows, error: sErr } = await supabaseAdmin
        .from('santri_accounts')
        .select('id')
        .eq('admin_id', adminId)
        .eq('is_active', true);

      if (sErr) {
        res.status(500).json({ error: 'Gagal memuat data santri.' });
        return;
      }
      ownedSantriIds = (sRows || []).map((s) => String(s.id));

      if (ownedSantriIds.length > 0) {
        const { data: lRows, error: lErr } = await supabaseAdmin
          .from('daily_logs')
          .select('tanggal, santri_id, anomaly_flags')
          .gte('tanggal', startDate)
          .lte('tanggal', endDate)
          .in('santri_id', ownedSantriIds);

        if (lErr) {
          res.status(500).json({ error: 'Gagal memuat ringkasan kalender.' });
          return;
        }
        monthLogs = (lRows || []) as { tanggal: string; santri_id: string; anomaly_flags: string[] }[];
      }
    } else {
      ownedSantriIds = storeSantris
        .filter((s) => s.admin_id === adminId && s.is_active)
        .map((s) => s.id);
      const ownedSet = new Set(ownedSantriIds);
      monthLogs = storeLogs
        .filter((l) => ownedSet.has(l.santri_id) && l.tanggal >= startDate && l.tanggal <= endDate)
        .map((l) => ({ tanggal: l.tanggal, santri_id: l.santri_id, anomaly_flags: l.anomaly_flags }));
    }

    const byDate = new Map<string, MonthCalendarDaySummary>();
    for (const row of monthLogs) {
      const existing = byDate.get(row.tanggal) || {
        tanggal: row.tanggal,
        sudahLaporCount: 0,
        terlambatCount: 0,
        anomaliCount: 0,
      };
      existing.sudahLaporCount += 1;
      if (row.anomaly_flags?.some((f) => f.startsWith('Terlambat Lapor'))) {
        existing.terlambatCount += 1;
      }
      if (row.anomaly_flags?.some((f) => f.startsWith('Perlu Dicek'))) {
        existing.anomaliCount += 1;
      }
      byDate.set(row.tanggal, existing);
    }

    const days = Array.from(byDate.values()).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
    res.json({
      year,
      month,
      tanggal_wib_hari_ini: wib.tanggal,
      totalSantriAktif: ownedSantriIds.length,
      days,
    });
  } catch {
    res.status(500).json({ error: 'Gagal memuat ringkasan kalender bulanan.' });
  }
});

app.get('/api/ustadzah/logs', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const wib = getWibInfo();
    const rawTanggal = String(req.query.tanggal || wib.tanggal).slice(0, 10);
    const tanggal = /^\d{4}-\d{2}-\d{2}$/.test(rawTanggal) ? rawTanggal : wib.tanggal;
    const kelasFilter = String(req.query.kelas || '').trim();
    const statusFilter = String(req.query.status || 'semua').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(500, Math.max(1, Number(req.query.pageSize) || 100));

    let allSantri: { id: string; nama_lengkap: string; kelas: string; kamar: string; kelas_kamar: string }[] = [];
    let logsForDate: DailyLogRow[] = [];

    if (supabaseAdmin) {
      let sRowsRaw: Array<{
        id: string;
        nama_lengkap: string;
        kelas?: string | null;
        kamar?: string | null;
        kelas_kamar: string;
      }> | null = null;

      const primary = await supabaseAdmin
        .from('santri_accounts')
        .select('id, nama_lengkap, kelas, kamar, kelas_kamar')
        .eq('admin_id', adminId)
        .eq('is_active', true)
        .order('nama_lengkap', { ascending: true });

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await supabaseAdmin
          .from('santri_accounts')
          .select('id, nama_lengkap, kelas_kamar')
          .eq('admin_id', adminId)
          .eq('is_active', true)
          .order('nama_lengkap', { ascending: true });
        if (fallback.error) {
          res.status(500).json({ error: 'Gagal memuat data santri.' });
          return;
        }
        sRowsRaw = fallback.data;
      } else if (primary.error) {
        res.status(500).json({ error: 'Gagal memuat data santri.' });
        return;
      } else {
        sRowsRaw = primary.data;
      }

      allSantri = (sRowsRaw || []).map((s) => {
        const kk = splitKelasKamar(s);
        return {
          id: s.id,
          nama_lengkap: s.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          kelas_kamar: kk.kelas_kamar,
        };
      });

      if (allSantri.length > 0) {
        const santriIds = allSantri.map((s) => s.id);
        const { data: lRows, error: lErr } = await supabaseAdmin
          .from('daily_logs')
          .select('id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
          .eq('tanggal', tanggal)
          .in('santri_id', santriIds)
          .order('updated_at', { ascending: false });

        if (lErr) {
          res.status(500).json({ error: 'Gagal memuat laporan harian.' });
          return;
        }
        logsForDate = (lRows || []) as DailyLogRow[];
      }
    } else {
      allSantri = storeSantris
        .filter((s) => s.admin_id === adminId && s.is_active)
        .map((s) => ({
          id: s.id,
          nama_lengkap: s.nama_lengkap,
          kelas: s.kelas,
          kamar: s.kamar,
          kelas_kamar: s.kelas_kamar,
        }));
      const ownedIds = new Set(allSantri.map((s) => s.id));
      logsForDate = storeLogs.filter((l) => l.tanggal === tanggal && ownedIds.has(l.santri_id));
    }

    const santriMap = new Map(allSantri.map((s) => [s.id, s]));
    const logBySantri = new Map(logsForDate.map((l) => [l.santri_id, l]));

    const totalSantriAktif = allSantri.length;
    const sudahLaporCount = logsForDate.filter((l) => santriMap.has(l.santri_id)).length;
    const terlambatCount = logsForDate.filter((l) =>
      l.anomaly_flags.some((f) => f.startsWith('Terlambat Lapor'))
    ).length;
    const anomaliCount = logsForDate.filter((l) =>
      l.anomaly_flags.some((f) => f.startsWith('Perlu Dicek'))
    ).length;

    const kelasOptions = Array.from(new Set(allSantri.map((s) => s.kelas_kamar))).sort();

    type RowWithStatus = {
      santri_id: string;
      nama_lengkap: string;
      kelas: string;
      kamar: string;
      kelas_kamar: string;
      log: UstadzahDailyLogView | null;
    };

    let combined: RowWithStatus[] = allSantri.map((s) => {
      const log = logBySantri.get(s.id);
      return {
        santri_id: s.id,
        nama_lengkap: s.nama_lengkap,
        kelas: s.kelas,
        kamar: s.kamar,
        kelas_kamar: s.kelas_kamar,
        log: log
          ? {
              ...log,
              nama_lengkap: s.nama_lengkap,
              kelas: s.kelas,
              kamar: s.kamar,
              kelas_kamar: s.kelas_kamar,
            }
          : null,
      };
    });

    if (kelasFilter) {
      combined = combined.filter((r) => r.kelas_kamar === kelasFilter);
    }
    if (search) {
      combined = combined.filter(
        (r) =>
          r.nama_lengkap.toLowerCase().includes(search) ||
          r.kelas_kamar.toLowerCase().includes(search)
      );
    }
    if (statusFilter === 'sudah_lapor') {
      combined = combined.filter((r) => Boolean(r.log));
    } else if (statusFilter === 'belum_lapor') {
      combined = combined.filter((r) => !r.log);
    } else if (statusFilter === 'terlambat') {
      combined = combined.filter((r) =>
        r.log?.anomaly_flags.some((f) => f.startsWith('Terlambat Lapor'))
      );
    } else if (statusFilter === 'anomali') {
      combined = combined.filter((r) =>
        r.log?.anomaly_flags.some((f) => f.startsWith('Perlu Dicek'))
      );
    } else if (statusFilter === 'diedit') {
      combined = combined.filter((r) => (r.log?.edit_count || 0) > 0);
    }

    const totalFiltered = combined.length;
    const offset = (page - 1) * pageSize;
    const paginated = combined.slice(offset, offset + pageSize);

    res.json({
      tanggal,
      tanggal_wib_hari_ini: wib.tanggal,
      summary: {
        totalSantriAktif,
        sudahLaporCount,
        terlambatCount,
        anomaliCount,
      },
      kelasOptions,
      pagination: {
        page,
        pageSize,
        total: totalFiltered,
        totalPages: Math.max(1, Math.ceil(totalFiltered / pageSize)),
      },
      items: paginated,
    });
  } catch {
    res.status(500).json({ error: 'Gagal memuat rekap laporan harian.' });
  }
});

app.get('/api/ustadzah/logs/:logId/audit', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const logId = String(req.params.logId || '');

    if (supabaseAdmin) {
      const { data: logRow, error: logErr } = await supabaseAdmin
        .from('daily_logs')
        .select('id, santri_id')
        .eq('id', logId)
        .maybeSingle();

      if (logErr || !logRow) {
        res.status(404).json({ error: 'Laporan tidak ditemukan.' });
        return;
      }

      const { data: ownerRow } = await supabaseAdmin
        .from('santri_accounts')
        .select('id')
        .eq('id', logRow.santri_id)
        .eq('admin_id', adminId)
        .maybeSingle();

      if (!ownerRow) {
        res.status(403).json({ error: 'Anda tidak memiliki akses ke log santri kamar lain.' });
        return;
      }

      const { data, error } = await supabaseAdmin
        .from('log_audit_history')
        .select('id, daily_log_id, field_changed, old_value, new_value, changed_at')
        .eq('daily_log_id', logId)
        .order('changed_at', { ascending: false });

      if (error) {
        res.status(500).json({ error: 'Gagal memuat riwayat perubahan.' });
        return;
      }
      res.json({ items: (data || []) as AuditHistoryItem[] });
      return;
    }

    const logRow = storeLogs.find((l) => l.id === logId);
    if (!logRow) {
      res.status(404).json({ error: 'Laporan tidak ditemukan.' });
      return;
    }
    const owner = storeSantris.find((s) => s.id === logRow.santri_id && s.admin_id === adminId);
    if (!owner) {
      res.status(403).json({ error: 'Anda tidak memiliki akses ke log santri kamar lain.' });
      return;
    }

    const items = storeAudits
      .filter((a) => a.daily_log_id === logId)
      .sort((a, b) => b.changed_at.localeCompare(a.changed_at));

    res.json({ items });
  } catch {
    res.status(500).json({ error: 'Gagal memuat audit log.' });
  }
});

app.get('/api/ustadzah/santri', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;

    if (supabaseAdmin) {
      let rawRows: Array<{
        id: string;
        admin_id: string;
        nama_lengkap: string;
        kelas?: string | null;
        kamar?: string | null;
        kelas_kamar: string;
        pin_encrypted?: string | null;
        parent_pin_hash?: string | null;
        is_active: boolean;
        last_login_at: string | null;
        created_at: string;
      }> = [];

      const primary = await supabaseAdmin
        .from('santri_accounts')
        .select('id, admin_id, nama_lengkap, kelas, kamar, kelas_kamar, pin_encrypted, parent_pin_hash, is_active, last_login_at, created_at')
        .eq('admin_id', adminId)
        .order('nama_lengkap', { ascending: true });

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await supabaseAdmin
          .from('santri_accounts')
          .select('id, admin_id, nama_lengkap, kelas_kamar, parent_pin_hash, is_active, last_login_at, created_at')
          .eq('admin_id', adminId)
          .order('nama_lengkap', { ascending: true });

        if (fallback.error) {
          res.status(500).json({
            error: isMissingTableError(fallback.error)
              ? 'Tabel database Supabase belum dibuat. Jalankan skrip SQL migrasi di SQL Editor Supabase.'
              : 'Gagal memuat daftar akun santri.',
          });
          return;
        }
        rawRows = fallback.data || [];
      } else if (primary.error) {
        res.status(500).json({
          error: isMissingTableError(primary.error)
            ? 'Tabel database Supabase belum dibuat. Jalankan skrip SQL migrasi di SQL Editor Supabase.'
            : 'Gagal memuat daftar akun santri.',
        });
        return;
      } else {
        rawRows = primary.data || [];
      }

      const items: SantriAccountRow[] = rawRows.map((row) => {
        const kk = splitKelasKamar(row);
        const enc = row.pin_encrypted || (row.parent_pin_hash?.startsWith('encv1:') ? row.parent_pin_hash : null);
        return {
          id: row.id,
          admin_id: row.admin_id,
          nama_lengkap: row.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          kelas_kamar: kk.kelas_kamar,
          has_credential_pin: Boolean(decryptCredentialPin(enc)),
          is_active: row.is_active,
          last_login_at: row.last_login_at,
          created_at: row.created_at,
        };
      });

      res.json({ items });
      return;
    }

    const items: SantriAccountRow[] = storeSantris
      .filter((s) => s.admin_id === adminId)
      .map((s) => ({
        id: s.id,
        admin_id: s.admin_id,
        nama_lengkap: s.nama_lengkap,
        kelas: s.kelas,
        kamar: s.kamar,
        kelas_kamar: s.kelas_kamar,
        has_credential_pin: Boolean(decryptCredentialPin(s.pin_encrypted)),
        is_active: s.is_active,
        last_login_at: s.last_login_at,
        created_at: s.created_at,
      }))
      .sort((a, b) => a.nama_lengkap.localeCompare(b.nama_lengkap, 'id'));

    res.json({ items });
  } catch {
    res.status(500).json({ error: 'Gagal memuat data akun santri.' });
  }
});

app.post('/api/ustadzah/santri', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const clientUuid = normalizeUuid(req.body?.uuid || req.body?.id);
    const nama_lengkap = String(req.body?.nama_lengkap || '').trim();
    const kelas = String(req.body?.kelas || '').trim();
    const kamar = String(req.body?.kamar || '').trim();
    const pin = String(req.body?.pin || '').trim();

    if (!nama_lengkap || !kelas || !kamar || !/^\d{4,6}$/.test(pin)) {
      res.status(400).json({ error: 'Nama lengkap, kelas, kamar, dan PIN login (4–6 digit) wajib diisi.' });
      return;
    }

    const kelas_kamar = formatKelasKamar(kelas, kamar);
    const pin_hash = hashSecret(pin);
    const pin_encrypted = encryptCredentialPin(pin);
    const nowIso = new Date().toISOString();

    if (supabaseAdmin) {
      await ensureUstadzahProfile(adminId, req.auth!.nama, req.auth!.email);

      if (clientUuid) {
        const byUuid = await supabaseAdmin
          .from('santri_accounts')
          .select('id, admin_id, uuid, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at, updated_at')
          .eq('admin_id', adminId)
          .or(`id.eq.${clientUuid},uuid.eq.${clientUuid}`)
          .maybeSingle();

        if (!byUuid.error && byUuid.data) {
          const kk = splitKelasKamar(byUuid.data);
          res.json({
            santri: {
              id: byUuid.data.id,
              admin_id: adminId,
              uuid: byUuid.data.uuid || byUuid.data.id,
              nama_lengkap: byUuid.data.nama_lengkap,
              kelas: kk.kelas,
              kamar: kk.kamar,
              kelas_kamar: kk.kelas_kamar,
              has_credential_pin: true,
              is_active: byUuid.data.is_active,
              last_login_at: byUuid.data.last_login_at,
              created_at: byUuid.data.created_at,
              updated_at: byUuid.data.updated_at || byUuid.data.created_at,
            },
            credential: {
              id: byUuid.data.id,
              nama_lengkap: byUuid.data.nama_lengkap,
              kelas: kk.kelas,
              kamar: kk.kamar,
              pin_awal: pin,
            },
          });
          return;
        }
      }

      const { data: existingInRoom } = await supabaseAdmin
        .from('santri_accounts')
        .select('id')
        .eq('admin_id', adminId)
        .ilike('nama_lengkap', escapeIlikeLiteral(nama_lengkap))
        .ilike('kelas_kamar', escapeIlikeLiteral(kelas_kamar))
        .maybeSingle();

      if (existingInRoom) {
        res.status(409).json({ error: 'Santri dengan nama, kelas, dan kamar tersebut sudah terdaftar.' });
        return;
      }

      let insertedId = '';
      let createdAt = nowIso;
      let updatedAt = nowIso;

      const primary = await supabaseAdmin
        .from('santri_accounts')
        .insert({
          ...(clientUuid ? { id: clientUuid, uuid: clientUuid } : {}),
          admin_id: adminId,
          nama_lengkap,
          kelas,
          kamar,
          kelas_kamar,
          pin_hash,
          pin_encrypted,
          parent_pin_hash: pin_encrypted,
          must_change_pin: false,
          is_active: true,
        })
        .select('id, created_at, updated_at')
        .single();

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await supabaseAdmin
          .from('santri_accounts')
          .insert({
            ...(clientUuid ? { id: clientUuid } : {}),
            admin_id: adminId,
            nama_lengkap,
            kelas_kamar,
            pin_hash,
            parent_pin_hash: pin_encrypted,
            must_change_pin: false,
            is_active: true,
          })
          .select('id, created_at')
          .single();

        if (fallback.error || !fallback.data) {
          res.status(500).json({
            error: isMissingTableError(fallback.error)
              ? 'Tabel database Supabase belum dibuat. Jalankan skrip SQL migrasi di SQL Editor Supabase.'
              : 'Gagal membuat akun santri.',
          });
          return;
        }
        insertedId = fallback.data.id;
        createdAt = fallback.data.created_at;
        updatedAt = createdAt;
      } else if (primary.error || !primary.data) {
        res.status(500).json({
          error: isMissingTableError(primary.error)
            ? 'Tabel database Supabase belum dibuat. Jalankan skrip SQL migrasi di SQL Editor Supabase.'
            : 'Gagal membuat akun santri.',
        });
        return;
      } else {
        insertedId = primary.data.id;
        createdAt = primary.data.created_at;
        updatedAt = (primary.data.updated_at as string | undefined) || createdAt;
      }

      const santri: SantriAccountRow = {
        id: insertedId,
        admin_id: adminId,
        uuid: clientUuid || insertedId,
        nama_lengkap,
        kelas,
        kamar,
        kelas_kamar,
        has_credential_pin: true,
        is_active: true,
        last_login_at: null,
        created_at: createdAt,
        updated_at: updatedAt,
      };

      res.json({
        santri,
        credential: {
          id: insertedId,
          nama_lengkap,
          kelas,
          kamar,
          pin_awal: pin,
        },
      });
      return;
    }

    if (clientUuid) {
      const existingByUuid = storeSantris.find(
        (s) => s.admin_id === adminId && (s.id === clientUuid || s.uuid === clientUuid)
      );
      if (existingByUuid) {
        res.json({
          santri: {
            id: existingByUuid.id,
            admin_id: existingByUuid.admin_id,
            uuid: existingByUuid.uuid || existingByUuid.id,
            nama_lengkap: existingByUuid.nama_lengkap,
            kelas: existingByUuid.kelas,
            kamar: existingByUuid.kamar,
            kelas_kamar: existingByUuid.kelas_kamar,
            has_credential_pin: true,
            is_active: existingByUuid.is_active,
            last_login_at: existingByUuid.last_login_at,
            created_at: existingByUuid.created_at,
            updated_at: existingByUuid.updated_at || existingByUuid.created_at,
          },
          credential: {
            id: existingByUuid.id,
            nama_lengkap: existingByUuid.nama_lengkap,
            kelas: existingByUuid.kelas,
            kamar: existingByUuid.kamar,
            pin_awal: pin,
          },
        });
        return;
      }
    }

    const duplicate = storeSantris.some(
      (s) =>
        s.admin_id === adminId &&
        s.nama_lengkap.trim().toLowerCase() === nama_lengkap.toLowerCase() &&
        s.kelas.trim().toLowerCase() === kelas.toLowerCase() &&
        s.kamar.trim().toLowerCase() === kamar.toLowerCase()
    );
    if (duplicate) {
      res.status(409).json({ error: 'Santri dengan nama, kelas, dan kamar tersebut sudah terdaftar.' });
      return;
    }

    const assignedId = clientUuid || `snt-${crypto.randomUUID().slice(0, 8)}`;
    const newSantri: StoreSantri = {
      id: assignedId,
      admin_id: adminId,
      uuid: assignedId,
      nama_lengkap,
      kelas,
      kamar,
      kelas_kamar,
      pin_hash,
      pin_encrypted,
      is_active: true,
      last_login_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    storeSantris.push(newSantri);
    persistLocalStore();

    res.json({
      santri: {
        id: newSantri.id,
        admin_id: newSantri.admin_id,
        uuid: newSantri.uuid,
        nama_lengkap: newSantri.nama_lengkap,
        kelas: newSantri.kelas,
        kamar: newSantri.kamar,
        kelas_kamar: newSantri.kelas_kamar,
        has_credential_pin: true,
        is_active: true,
        last_login_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      credential: {
        id: newSantri.id,
        nama_lengkap,
        kelas,
        kamar,
        pin_awal: pin,
      },
    });
  } catch {
    res.status(500).json({ error: 'Gagal menambahkan akun santri.' });
  }
});

app.get('/api/ustadzah/santri/:id/credential', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const id = String(req.params.id || '');

    if (supabaseAdmin) {
      let row: {
        id: string;
        nama_lengkap: string;
        kelas?: string | null;
        kamar?: string | null;
        kelas_kamar: string;
        pin_encrypted?: string | null;
        parent_pin_hash?: string | null;
      } | null = null;

      const primary = await supabaseAdmin
        .from('santri_accounts')
        .select('id, nama_lengkap, kelas, kamar, kelas_kamar, pin_encrypted, parent_pin_hash')
        .eq('id', id)
        .eq('admin_id', adminId)
        .maybeSingle();

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await supabaseAdmin
          .from('santri_accounts')
          .select('id, nama_lengkap, kelas_kamar, parent_pin_hash')
          .eq('id', id)
          .eq('admin_id', adminId)
          .maybeSingle();
        row = fallback.data;
      } else {
        row = primary.data;
      }

      if (!row) {
        res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
        return;
      }

      const enc = row.pin_encrypted || (row.parent_pin_hash?.startsWith('encv1:') ? row.parent_pin_hash : null);
      const pin = decryptCredentialPin(enc);
      if (!pin) {
        res.status(404).json({
          error: 'PIN login untuk akun lama belum tersimpan untuk unduh ulang. Hapus dan daftarkan ulang akun ini bila perlu.',
        });
        return;
      }

      const kk = splitKelasKamar(row);
      res.json({
        credential: {
          id: row.id,
          nama_lengkap: row.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          pin_awal: pin,
        },
      });
      return;
    }

    const found = storeSantris.find((s) => s.id === id && s.admin_id === adminId);
    if (!found) {
      res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
      return;
    }
    const pin = decryptCredentialPin(found.pin_encrypted);
    if (!pin) {
      res.status(404).json({ error: 'PIN kredensial belum tersedia.' });
      return;
    }

    res.json({
      credential: {
        id: found.id,
        nama_lengkap: found.nama_lengkap,
        kelas: found.kelas,
        kamar: found.kamar,
        pin_awal: pin,
      },
    });
  } catch {
    res.status(500).json({ error: 'Gagal memuat kartu kredensial santri.' });
  }
});

app.get('/api/ustadzah/santri/:id/logs', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const santriId = String(req.params.id || '');
    const wib = getWibInfo();

    if (supabaseAdmin) {
      let row: {
        id: string;
        nama_lengkap: string;
        kelas?: string | null;
        kamar?: string | null;
        kelas_kamar: string;
        is_active: boolean;
        last_login_at: string | null;
        created_at: string;
      } | null = null;

      const primary = await supabaseAdmin
        .from('santri_accounts')
        .select('id, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at')
        .eq('id', santriId)
        .eq('admin_id', adminId)
        .maybeSingle();

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await supabaseAdmin
          .from('santri_accounts')
          .select('id, nama_lengkap, kelas_kamar, is_active, last_login_at, created_at')
          .eq('id', santriId)
          .eq('admin_id', adminId)
          .maybeSingle();
        if (fallback.error) {
          res.status(500).json({ error: 'Gagal memuat data santri.' });
          return;
        }
        row = fallback.data;
      } else if (primary.error) {
        res.status(500).json({ error: 'Gagal memuat data santri.' });
        return;
      } else {
        row = primary.data;
      }

      if (!row) {
        res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
        return;
      }

      const { data: logsData, error: logsErr } = await supabaseAdmin
        .from('daily_logs')
        .select('id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags')
        .eq('santri_id', santriId)
        .order('tanggal', { ascending: false })
        .limit(365);

      if (logsErr) {
        res.status(500).json({ error: 'Gagal memuat riwayat laporan sholat santri.' });
        return;
      }

      let santriHaidPeriods: HaidPeriodRow[] = [];
      const haidRes = await supabaseAdmin
        .from('santri_haid_periods')
        .select(HAID_SELECT_COLS)
        .eq('santri_id', santriId)
        .eq('admin_id', adminId)
        .order('start_date', { ascending: false })
        .limit(120);
      if (!haidRes.error && Array.isArray(haidRes.data)) {
        santriHaidPeriods = haidRes.data as unknown as HaidPeriodRow[];
      }

      const kk = splitKelasKamar(row);
      res.json({
        santri: {
          id: row.id,
          nama_lengkap: row.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          kelas_kamar: kk.kelas_kamar,
          is_active: row.is_active,
          last_login_at: row.last_login_at,
          created_at: row.created_at,
        },
        tanggal_wib_hari_ini: wib.tanggal,
        logs: (logsData || []) as DailyLogRow[],
        haid_periods: santriHaidPeriods,
      });
      return;
    }

    const found = storeSantris.find((s) => s.id === santriId && s.admin_id === adminId);
    if (!found) {
      res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
      return;
    }

    const logs = storeLogs
      .filter((l) => l.santri_id === santriId)
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal))
      .slice(0, 365);

    const haidPeriods = storeHaidPeriods
      .filter((h) => h.santri_id === santriId && h.admin_id === adminId)
      .sort((a, b) => b.start_date.localeCompare(a.start_date));

    res.json({
      santri: {
        id: found.id,
        nama_lengkap: found.nama_lengkap,
        kelas: found.kelas,
        kamar: found.kamar,
        kelas_kamar: found.kelas_kamar,
        is_active: found.is_active,
        last_login_at: found.last_login_at,
        created_at: found.created_at,
      },
      tanggal_wib_hari_ini: wib.tanggal,
      logs,
      haid_periods: haidPeriods,
    });
  } catch {
    res.status(500).json({ error: 'Gagal memuat laporan lengkap santri.' });
  }
});

app.patch('/api/ustadzah/santri/:id/toggle-active', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const id = String(req.params.id || '');
    const isActive = Boolean(req.body?.is_active);
    const nowIso = new Date().toISOString();

    if (supabaseAdmin) {
      let row: {
        id: string;
        admin_id: string;
        uuid?: string | null;
        nama_lengkap: string;
        kelas?: string | null;
        kamar?: string | null;
        kelas_kamar: string;
        is_active: boolean;
        last_login_at: string | null;
        created_at: string;
        updated_at?: string | null;
      } | null = null;

      const primary = await supabaseAdmin
        .from('santri_accounts')
        .update({ is_active: isActive, updated_at: nowIso })
        .eq('id', id)
        .eq('admin_id', adminId)
        .select('id, admin_id, uuid, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at, updated_at')
        .maybeSingle();

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await supabaseAdmin
          .from('santri_accounts')
          .update({ is_active: isActive })
          .eq('id', id)
          .eq('admin_id', adminId)
          .select('id, admin_id, nama_lengkap, kelas_kamar, is_active, last_login_at, created_at')
          .maybeSingle();
        row = fallback.data;
      } else {
        row = primary.data;
      }

      if (!row) {
        res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
        return;
      }
      const kk = splitKelasKamar(row);
      res.json({
        ok: true,
        is_active: isActive,
        santri: {
          id: row.id,
          admin_id: row.admin_id,
          uuid: row.uuid || row.id,
          nama_lengkap: row.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          kelas_kamar: kk.kelas_kamar,
          is_active: row.is_active,
          last_login_at: row.last_login_at,
          created_at: row.created_at,
          updated_at: row.updated_at || nowIso,
        },
      });
      return;
    }

    const found = storeSantris.find((s) => s.id === id && s.admin_id === adminId);
    if (!found) {
      res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
      return;
    }
    found.is_active = isActive;
    found.updated_at = nowIso;
    persistLocalStore();
    res.json({
      ok: true,
      is_active: isActive,
      santri: {
        id: found.id,
        admin_id: found.admin_id,
        uuid: found.uuid || found.id,
        nama_lengkap: found.nama_lengkap,
        kelas: found.kelas,
        kamar: found.kamar,
        kelas_kamar: found.kelas_kamar,
        has_credential_pin: Boolean(decryptCredentialPin(found.pin_encrypted)),
        is_active: found.is_active,
        last_login_at: found.last_login_at,
        created_at: found.created_at,
        updated_at: found.updated_at,
      },
    });
  } catch {
    res.status(500).json({ error: 'Gagal mengubah status akun santri.' });
  }
});

app.patch('/api/ustadzah/santri/:id/pin', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const id = String(req.params.id || '');
    const pin = String(req.body?.pin || '').trim();
    if (!/^\d{4,6}$/.test(pin)) {
      res.status(400).json({ error: 'PIN baru harus berupa angka 4–6 digit.' });
      return;
    }

    const pin_hash = hashSecret(pin);
    const pin_encrypted = encryptCredentialPin(pin);
    const nowIso = new Date().toISOString();

    if (supabaseAdmin) {
      let row: {
        id: string;
        admin_id: string;
        uuid?: string | null;
        nama_lengkap: string;
        kelas?: string | null;
        kamar?: string | null;
        kelas_kamar: string;
        is_active: boolean;
        last_login_at: string | null;
        created_at: string;
        updated_at?: string | null;
      } | null = null;

      const primary = await supabaseAdmin
        .from('santri_accounts')
        .update({ pin_hash, pin_encrypted, parent_pin_hash: pin_encrypted, updated_at: nowIso })
        .eq('id', id)
        .eq('admin_id', adminId)
        .select('id, admin_id, uuid, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at, updated_at')
        .maybeSingle();

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await supabaseAdmin
          .from('santri_accounts')
          .update({ pin_hash, parent_pin_hash: pin_encrypted })
          .eq('id', id)
          .eq('admin_id', adminId)
          .select('id, admin_id, nama_lengkap, kelas_kamar, is_active, last_login_at, created_at')
          .maybeSingle();
        row = fallback.data;
      } else {
        row = primary.data;
      }

      if (!row) {
        res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
        return;
      }
      const kk = splitKelasKamar(row);
      res.json({
        ok: true,
        santri: {
          id: row.id,
          admin_id: row.admin_id,
          uuid: row.uuid || row.id,
          nama_lengkap: row.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          kelas_kamar: kk.kelas_kamar,
          has_credential_pin: true,
          is_active: row.is_active,
          last_login_at: row.last_login_at,
          created_at: row.created_at,
          updated_at: row.updated_at || nowIso,
        },
        credential: {
          id: row.id,
          nama_lengkap: row.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          pin_awal: pin,
        },
      });
      return;
    }

    const found = storeSantris.find((s) => s.id === id && s.admin_id === adminId);
    if (!found) {
      res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
      return;
    }
    found.pin_hash = pin_hash;
    found.pin_encrypted = pin_encrypted;
    found.updated_at = nowIso;
    persistLocalStore();
    res.json({
      ok: true,
      santri: {
        id: found.id,
        admin_id: found.admin_id,
        uuid: found.uuid || found.id,
        nama_lengkap: found.nama_lengkap,
        kelas: found.kelas,
        kamar: found.kamar,
        kelas_kamar: found.kelas_kamar,
        has_credential_pin: true,
        is_active: found.is_active,
        last_login_at: found.last_login_at,
        created_at: found.created_at,
        updated_at: found.updated_at,
      },
      credential: {
        id: found.id,
        nama_lengkap: found.nama_lengkap,
        kelas: found.kelas,
        kamar: found.kamar,
        pin_awal: pin,
      },
    });
  } catch {
    res.status(500).json({ error: 'Gagal mengubah PIN santri.' });
  }
});

app.delete('/api/ustadzah/santri/:id', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const id = String(req.params.id || '');

    if (supabaseAdmin) {
      const { data: targetSantri, error: findErr } = await supabaseAdmin
        .from('santri_accounts')
        .select('id')
        .eq('id', id)
        .eq('admin_id', adminId)
        .maybeSingle();

      if (findErr) {
        res.status(500).json({ error: 'Gagal memverifikasi akun santri.' });
        return;
      }
      if (!targetSantri) {
        res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
        return;
      }

      const { data: santriLogs, error: fetchLogsErr } = await supabaseAdmin
        .from('daily_logs')
        .select('id')
        .eq('santri_id', id);

      if (fetchLogsErr) {
        res.status(500).json({ error: 'Gagal memeriksa riwayat laporan santri.' });
        return;
      }

      const logIds = (santriLogs || []).map((row) => String(row.id));
      for (let i = 0; i < logIds.length; i += 100) {
        const chunk = logIds.slice(i, i + 100);
        const { error: delAuditErr } = await supabaseAdmin
          .from('log_audit_history')
          .delete()
          .in('daily_log_id', chunk);

        if (delAuditErr) {
          res.status(500).json({ error: 'Gagal menghapus riwayat edit laporan santri.' });
          return;
        }
      }

      const { error: delLogsErr } = await supabaseAdmin
        .from('daily_logs')
        .delete()
        .eq('santri_id', id);

      if (delLogsErr) {
        res.status(500).json({ error: 'Gagal menghapus riwayat laporan sholat santri.' });
        return;
      }

      const { data, error } = await supabaseAdmin
        .from('santri_accounts')
        .delete()
        .eq('id', id)
        .eq('admin_id', adminId)
        .select('id')
        .maybeSingle();

      if (error) {
        res.status(500).json({ error: 'Gagal menghapus akun santri.' });
        return;
      }
      if (!data) {
        res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
        return;
      }

      removeSantriFromLocalStore(id, adminId);
      res.json({ ok: true, id: data.id });
      return;
    }

    const exists = storeSantris.some((s) => s.id === id && s.admin_id === adminId);
    if (!exists) {
      res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
      return;
    }
    removeSantriFromLocalStore(id, adminId);

    res.json({ ok: true, id });
  } catch {
    res.status(500).json({ error: 'Gagal menghapus akun santri.' });
  }
});

// ============================================================================
// API ROUTES: SISTEM UDZUR HAID HYBRID (SANTRI MANDIRI + KONTROL USTADZAH)
// ============================================================================
app.post('/api/santri/haid/start', requireAuth('santri'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const santriId = req.auth!.id;
    const now = new Date();
    const wib = getWibInfo(now);
    const santriState = await getActiveSantriAdminId(santriId);
    if (!santriState.active || !santriState.adminId) {
      res.status(401).json({ error: 'Akun santri tidak aktif atau telah dihapus.' });
      return;
    }

    const adminWinMeta = await getAdminSholatWindowsWithMeta(santriState.adminId);
    const isDaerah = adminWinMeta.locationConfig.schedule_mode === 'daerah';
    const deviceLoc = isDaerah ? sanitizePrayerLocationServer(req.body?.location_config) : null;
    const effectiveLoc = deviceLoc || adminWinMeta.locationConfig;
    const localClock = getClockInfoForTzOffsetServer(effectiveLoc.tz_offset_hours, now);

    const startSlot = String(req.body?.start_slot || '').trim().toLowerCase();
    if (!VALID_SHOLAT_KEYS.has(startSlot)) {
      res.status(400).json({ error: 'Waktu sholat mulai haid tidak valid.' });
      return;
    }
    const note = String(req.body?.note || '').trim().slice(0, 200);

    if (supabaseAdmin) {
      const activeCheck = await supabaseAdmin
        .from('santri_haid_periods')
        .select('id')
        .eq('santri_id', santriId)
        .eq('status', 'active')
        .maybeSingle();

      if (activeCheck.error) {
        if (isMissingTableError(activeCheck.error)) {
          res.status(503).json({
            error: 'Fitur udzur haid belum aktif di database. Jalankan SQL migrasi 003_haid_periods.sql di Supabase.',
          });
          return;
        }
        res.status(500).json({ error: 'Gagal memeriksa status haid santri.' });
        return;
      }
      if (activeCheck.data) {
        res.status(409).json({ error: 'Mode udzur haid saat ini sudah aktif.' });
        return;
      }

      const ins = await supabaseAdmin
        .from('santri_haid_periods')
        .insert({
          admin_id: santriState.adminId,
          santri_id: santriId,
          start_date: localClock.tanggal,
          start_slot: startSlot,
          status: 'active',
          note,
          started_by_role: 'santri',
          created_at: wib.iso,
          updated_at: wib.iso,
        })
        .select(HAID_SELECT_COLS)
        .single();

      if (ins.error || !ins.data) {
        res.status(500).json({ error: 'Gagal mengaktifkan mode udzur haid.' });
        return;
      }
      res.status(201).json({ period: ins.data as unknown as HaidPeriodRow, server_now_iso: wib.iso });
      return;
    }

    if (storeHaidPeriods.some((h) => h.santri_id === santriId && h.status === 'active')) {
      res.status(409).json({ error: 'Mode udzur haid saat ini sudah aktif.' });
      return;
    }
    const period: HaidPeriodRow = {
      id: crypto.randomUUID(),
      admin_id: santriState.adminId,
      santri_id: santriId,
      start_date: localClock.tanggal,
      start_slot: startSlot as SholatKey,
      end_date: null,
      end_slot: null,
      status: 'active',
      note,
      started_by_role: 'santri',
      ended_by_role: null,
      ended_at: null,
      cancelled_at: null,
      cancel_reason: '',
      created_at: wib.iso,
      updated_at: wib.iso,
    };
    storeHaidPeriods.push(period);
    persistLocalStore();
    res.status(201).json({ period, server_now_iso: wib.iso });
  } catch {
    res.status(500).json({ error: 'Gagal mengaktifkan mode udzur haid.' });
  }
});

app.post('/api/santri/haid/end', requireAuth('santri'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const santriId = req.auth!.id;
    const now = new Date();
    const wib = getWibInfo(now);
    const santriState = await getActiveSantriAdminId(santriId);
    if (!santriState.active) {
      res.status(401).json({ error: 'Akun santri tidak aktif atau telah dihapus.' });
      return;
    }

    const adminWinMeta = santriState.adminId
      ? await getAdminSholatWindowsWithMeta(santriState.adminId)
      : {
          windows: computeKemenagWindowsServer(wib.tanggal, DEFAULT_PRAYER_LOCATION_SERVER),
          locationConfig: DEFAULT_PRAYER_LOCATION_SERVER,
          updatedAt: null,
        };
    const isDaerah = adminWinMeta.locationConfig.schedule_mode === 'daerah';
    const deviceLoc = isDaerah ? sanitizePrayerLocationServer(req.body?.location_config) : null;
    const effectiveLoc = deviceLoc || adminWinMeta.locationConfig;
    const localClock = getClockInfoForTzOffsetServer(effectiveLoc.tz_offset_hours, now);

    const endSlot = String(req.body?.end_slot || '').trim().toLowerCase();
    if (!VALID_HAID_END_SLOTS.has(endSlot)) {
      res.status(400).json({ error: 'Waktu sholat mulai suci tidak valid.' });
      return;
    }
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 200) : undefined;

    if (supabaseAdmin) {
      const activeRes = await supabaseAdmin
        .from('santri_haid_periods')
        .select(HAID_SELECT_COLS)
        .eq('santri_id', santriId)
        .eq('status', 'active')
        .maybeSingle();

      if (activeRes.error) {
        if (isMissingTableError(activeRes.error)) {
          res.status(503).json({
            error: 'Fitur udzur haid belum aktif di database. Jalankan SQL migrasi 003_haid_periods.sql di Supabase.',
          });
          return;
        }
        res.status(500).json({ error: 'Gagal memuat status haid aktif.' });
        return;
      }

      const activePeriod = activeRes.data as unknown as HaidPeriodRow | null;
      if (!activePeriod) {
        res.status(404).json({ error: 'Tidak ada mode udzur haid yang sedang aktif.' });
        return;
      }

      if (
        activePeriod.start_date === localClock.tanggal &&
        HAID_CHRONO_INDEX[endSlot] < HAID_CHRONO_INDEX[activePeriod.start_slot]
      ) {
        res.status(400).json({
          error: 'Waktu mulai suci tidak boleh lebih awal dari waktu mulai haid hari ini.',
        });
        return;
      }

      const upd = await supabaseAdmin
        .from('santri_haid_periods')
        .update({
          end_date: localClock.tanggal,
          end_slot: endSlot,
          status: 'completed',
          ended_by_role: 'santri',
          ended_at: wib.iso,
          updated_at: wib.iso,
          ...(note !== undefined ? { note } : {}),
        })
        .eq('id', activePeriod.id)
        .eq('santri_id', santriId)
        .select(HAID_SELECT_COLS)
        .single();

      if (upd.error || !upd.data) {
        res.status(500).json({ error: 'Gagal menandai sudah suci.' });
        return;
      }
      res.json({ period: upd.data as unknown as HaidPeriodRow, server_now_iso: wib.iso });
      return;
    }

    const active = storeHaidPeriods.find((h) => h.santri_id === santriId && h.status === 'active');
    if (!active) {
      res.status(404).json({ error: 'Tidak ada mode udzur haid yang sedang aktif.' });
      return;
    }
    if (
      active.start_date === localClock.tanggal &&
      HAID_CHRONO_INDEX[endSlot] < HAID_CHRONO_INDEX[active.start_slot]
    ) {
      res.status(400).json({
        error: 'Waktu mulai suci tidak boleh lebih awal dari waktu mulai haid hari ini.',
      });
      return;
    }
    active.end_date = localClock.tanggal;
    active.end_slot = endSlot as HaidEndSlot;
    active.status = 'completed';
    active.ended_by_role = 'santri';
    active.ended_at = wib.iso;
    active.updated_at = wib.iso;
    if (note !== undefined) active.note = note;
    persistLocalStore();
    res.json({ period: active, server_now_iso: wib.iso });
  } catch {
    res.status(500).json({ error: 'Gagal menandai sudah suci.' });
  }
});

app.get('/api/ustadzah/haid', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    if (supabaseAdmin) {
      const { data, error } = await supabaseAdmin
        .from('santri_haid_periods')
        .select(HAID_SELECT_COLS)
        .eq('admin_id', adminId)
        .order('start_date', { ascending: false })
        .limit(500);
      if (error) {
        if (isMissingTableError(error)) {
          res.json({ items: [], table_ready: false });
          return;
        }
        res.status(500).json({ error: 'Gagal memuat data udzur haid.' });
        return;
      }
      res.json({ items: (data || []) as unknown as HaidPeriodRow[], table_ready: true });
      return;
    }
    const items = storeHaidPeriods
      .filter((h) => h.admin_id === adminId)
      .sort((a, b) => b.start_date.localeCompare(a.start_date));
    res.json({ items, table_ready: true });
  } catch {
    res.status(500).json({ error: 'Gagal memuat data udzur haid.' });
  }
});

app.post('/api/ustadzah/haid/start', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const wib = getWibInfo();
    const santriId = String(req.body?.santri_id || '').trim();
    const startDate = String(req.body?.start_date || wib.tanggal).trim();
    const startSlot = String(req.body?.start_slot || 'subuh').trim().toLowerCase();
    const note = String(req.body?.note || '').trim().slice(0, 200);

    if (!santriId) {
      res.status(400).json({ error: 'ID santri wajib diisi.' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || startDate > wib.tanggal) {
      res.status(400).json({ error: 'Tanggal mulai haid tidak valid atau melebihi hari ini.' });
      return;
    }
    if (!VALID_SHOLAT_KEYS.has(startSlot)) {
      res.status(400).json({ error: 'Waktu sholat mulai haid tidak valid.' });
      return;
    }

    if (supabaseAdmin) {
      const { data: owned } = await supabaseAdmin
        .from('santri_accounts')
        .select('id')
        .eq('id', santriId)
        .eq('admin_id', adminId)
        .maybeSingle();
      if (!owned) {
        res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
        return;
      }
      const activeCheck = await supabaseAdmin
        .from('santri_haid_periods')
        .select('id')
        .eq('santri_id', santriId)
        .eq('status', 'active')
        .maybeSingle();
      if (activeCheck.error) {
        if (isMissingTableError(activeCheck.error)) {
          res.status(503).json({
            error: 'Tabel santri_haid_periods belum dibuat. Jalankan SQL migrasi 003_haid_periods.sql di Supabase.',
          });
          return;
        }
        res.status(500).json({ error: 'Gagal memeriksa status haid santri.' });
        return;
      }
      if (activeCheck.data) {
        res.status(409).json({ error: 'Santri tersebut sudah sedang dalam mode udzur haid.' });
        return;
      }
      const ins = await supabaseAdmin
        .from('santri_haid_periods')
        .insert({
          admin_id: adminId,
          santri_id: santriId,
          start_date: startDate,
          start_slot: startSlot,
          status: 'active',
          note,
          started_by_role: 'ustadzah',
          created_at: wib.iso,
          updated_at: wib.iso,
        })
        .select(HAID_SELECT_COLS)
        .single();
      if (ins.error || !ins.data) {
        res.status(500).json({ error: 'Gagal mencatat mode udzur haid.' });
        return;
      }
      res.status(201).json({ period: ins.data as unknown as HaidPeriodRow, server_now_iso: wib.iso });
      return;
    }

    const owned = storeSantris.some((s) => s.id === santriId && s.admin_id === adminId);
    if (!owned) {
      res.status(404).json({ error: 'Santri tidak ditemukan di kamar Anda.' });
      return;
    }
    if (storeHaidPeriods.some((h) => h.santri_id === santriId && h.status === 'active')) {
      res.status(409).json({ error: 'Santri tersebut sudah sedang dalam mode udzur haid.' });
      return;
    }
    const period: HaidPeriodRow = {
      id: crypto.randomUUID(),
      admin_id: adminId,
      santri_id: santriId,
      start_date: startDate,
      start_slot: startSlot as SholatKey,
      end_date: null,
      end_slot: null,
      status: 'active',
      note,
      started_by_role: 'ustadzah',
      ended_by_role: null,
      ended_at: null,
      cancelled_at: null,
      cancel_reason: '',
      created_at: wib.iso,
      updated_at: wib.iso,
    };
    storeHaidPeriods.push(period);
    persistLocalStore();
    res.status(201).json({ period, server_now_iso: wib.iso });
  } catch {
    res.status(500).json({ error: 'Gagal mencatat mode udzur haid.' });
  }
});

app.patch('/api/ustadzah/haid/:periodId/end', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const periodId = String(req.params.periodId || '');
    const wib = getWibInfo();
    const endDate = String(req.body?.end_date || wib.tanggal).trim();
    const endSlot = String(req.body?.end_slot || 'subuh').trim().toLowerCase();
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 200) : undefined;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate > wib.tanggal) {
      res.status(400).json({ error: 'Tanggal suci tidak valid atau melebihi hari ini.' });
      return;
    }
    if (!VALID_HAID_END_SLOTS.has(endSlot)) {
      res.status(400).json({ error: 'Waktu sholat mulai suci tidak valid.' });
      return;
    }

    if (supabaseAdmin) {
      const existingRes = await supabaseAdmin
        .from('santri_haid_periods')
        .select(HAID_SELECT_COLS)
        .eq('id', periodId)
        .eq('admin_id', adminId)
        .maybeSingle();
      if (existingRes.error) {
        if (isMissingTableError(existingRes.error)) {
          res.status(503).json({
            error: 'Tabel santri_haid_periods belum dibuat. Jalankan SQL migrasi 003_haid_periods.sql di Supabase.',
          });
          return;
        }
        res.status(500).json({ error: 'Gagal memeriksa periode haid.' });
        return;
      }
      const existing = existingRes.data as unknown as HaidPeriodRow | null;
      if (!existing) {
        res.status(404).json({ error: 'Data haid tidak ditemukan di kamar Anda.' });
        return;
      }
      if (existing.status === 'cancelled') {
        res.status(400).json({ error: 'Periode haid ini sudah dibatalkan.' });
        return;
      }
      if (endDate < existing.start_date) {
        res.status(400).json({ error: 'Tanggal suci tidak boleh lebih awal dari tanggal mulai haid.' });
        return;
      }
      if (
        endDate === existing.start_date &&
        HAID_CHRONO_INDEX[endSlot] < HAID_CHRONO_INDEX[existing.start_slot]
      ) {
        res.status(400).json({ error: 'Waktu mulai suci tidak boleh lebih awal dari waktu mulai haid.' });
        return;
      }
      const upd = await supabaseAdmin
        .from('santri_haid_periods')
        .update({
          end_date: endDate,
          end_slot: endSlot,
          status: 'completed',
          ended_by_role: 'ustadzah',
          ended_at: wib.iso,
          updated_at: wib.iso,
          ...(note !== undefined ? { note } : {}),
        })
        .eq('id', periodId)
        .eq('admin_id', adminId)
        .select(HAID_SELECT_COLS)
        .single();
      if (upd.error || !upd.data) {
        res.status(500).json({ error: 'Gagal menandai santri sudah suci.' });
        return;
      }
      res.json({ period: upd.data as unknown as HaidPeriodRow, server_now_iso: wib.iso });
      return;
    }

    const existing = storeHaidPeriods.find((h) => h.id === periodId && h.admin_id === adminId);
    if (!existing) {
      res.status(404).json({ error: 'Data haid tidak ditemukan di kamar Anda.' });
      return;
    }
    if (existing.status === 'cancelled') {
      res.status(400).json({ error: 'Periode haid ini sudah dibatalkan.' });
      return;
    }
    if (endDate < existing.start_date) {
      res.status(400).json({ error: 'Tanggal suci tidak boleh lebih awal dari tanggal mulai haid.' });
      return;
    }
    if (
      endDate === existing.start_date &&
      HAID_CHRONO_INDEX[endSlot] < HAID_CHRONO_INDEX[existing.start_slot]
    ) {
      res.status(400).json({ error: 'Waktu mulai suci tidak boleh lebih awal dari waktu mulai haid.' });
      return;
    }
    existing.end_date = endDate;
    existing.end_slot = endSlot as HaidEndSlot;
    existing.status = 'completed';
    existing.ended_by_role = 'ustadzah';
    existing.ended_at = wib.iso;
    existing.updated_at = wib.iso;
    if (note !== undefined) existing.note = note;
    persistLocalStore();
    res.json({ period: existing, server_now_iso: wib.iso });
  } catch {
    res.status(500).json({ error: 'Gagal menandai santri sudah suci.' });
  }
});

app.patch('/api/ustadzah/haid/:periodId/cancel', requireAuth('ustadzah'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const adminId = req.auth!.id;
    const periodId = String(req.params.periodId || '');
    const wib = getWibInfo();
    const cancelReason = String(req.body?.cancel_reason || 'Dibatalkan oleh Ustadzah')
      .trim()
      .slice(0, 200);

    if (supabaseAdmin) {
      const existingRes = await supabaseAdmin
        .from('santri_haid_periods')
        .select('id, status')
        .eq('id', periodId)
        .eq('admin_id', adminId)
        .maybeSingle();
      if (existingRes.error) {
        if (isMissingTableError(existingRes.error)) {
          res.status(503).json({
            error: 'Tabel santri_haid_periods belum dibuat. Jalankan SQL migrasi 003_haid_periods.sql di Supabase.',
          });
          return;
        }
        res.status(500).json({ error: 'Gagal memeriksa periode haid.' });
        return;
      }
      if (!existingRes.data) {
        res.status(404).json({ error: 'Data haid tidak ditemukan di kamar Anda.' });
        return;
      }
      const upd = await supabaseAdmin
        .from('santri_haid_periods')
        .update({
          status: 'cancelled',
          cancelled_at: wib.iso,
          cancel_reason: cancelReason,
          updated_at: wib.iso,
        })
        .eq('id', periodId)
        .eq('admin_id', adminId)
        .select(HAID_SELECT_COLS)
        .single();
      if (upd.error || !upd.data) {
        res.status(500).json({ error: 'Gagal membatalkan status haid.' });
        return;
      }
      res.json({ period: upd.data as unknown as HaidPeriodRow, server_now_iso: wib.iso });
      return;
    }

    const existing = storeHaidPeriods.find((h) => h.id === periodId && h.admin_id === adminId);
    if (!existing) {
      res.status(404).json({ error: 'Data haid tidak ditemukan di kamar Anda.' });
      return;
    }
    existing.status = 'cancelled';
    existing.cancelled_at = wib.iso;
    existing.cancel_reason = cancelReason;
    existing.updated_at = wib.iso;
    persistLocalStore();
    res.json({ period: existing, server_now_iso: wib.iso });
  } catch {
    res.status(500).json({ error: 'Gagal membatalkan status haid.' });
  }
});

// ============================================================================
// VITE / STATIC SERVING
// ============================================================================
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mutabaah server listening on http://0.0.0.0:${PORT} (${USE_SUPABASE ? 'Supabase' : 'In-Memory Mode'})`);
  });
}

startServer();
