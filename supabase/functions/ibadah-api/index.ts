// Supabase Edge Function: ibadah-api
// Runtime: Deno (Supabase Edge Runtime)
// Deploy: supabase functions deploy ibadah-api --no-verify-jwt

import { Buffer } from "node:buffer";
import crypto from "node:crypto";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

type SholatKey =
  | "subuh"
  | "dhuha"
  | "dzuhur"
  | "ashar"
  | "maghrib"
  | "isya"
  | "tahajud";

type SholatStatus = "Jamaah" | "Munfarid";

interface SholatSlotEntry {
  status: SholatStatus;
  reported_at: string;
  is_late_report: boolean;
}

type SholatDataMap = Partial<Record<SholatKey, SholatSlotEntry>>;

interface SholatTimeWindow {
  startMinutes: number;
  endMinutes: number;
}

type SholatWindowsMap = Record<SholatKey, SholatTimeWindow>;

interface DailyLogRow {
  id: string;
  admin_id?: string;
  uuid?: string;
  santri_id: string;
  tanggal: string;
  sholat_data: SholatDataMap;
  submitted_at: string;
  updated_at: string;
  edit_count: number;
  anomaly_flags: string[];
}

interface AuditHistoryItem {
  id: string;
  daily_log_id: string;
  field_changed: string;
  old_value: string;
  new_value: string;
  changed_at: string;
}

interface MonthCalendarDaySummary {
  tanggal: string;
  sudahLaporCount: number;
  terlambatCount: number;
  anomaliCount: number;
}

interface SessionPayload {
  role: "ustadzah" | "santri";
  id: string;
  admin_id?: string;
  santri_id?: string;
  nama: string;
  email?: string;
  kelas?: string;
  kamar?: string;
  kelas_kamar?: string;
  iat?: number;
  exp: number;
}

const EDIT_WINDOW_MS = 20 * 60 * 1000;
const SESSION_DURATION_SEC = 30 * 24 * 60 * 60;

const SHOLAT_KEYS: SholatKey[] = [
  "subuh",
  "dhuha",
  "dzuhur",
  "ashar",
  "maghrib",
  "isya",
  "tahajud",
];

const SHOLAT_LABELS: Record<SholatKey, string> = {
  subuh: "Subuh",
  dhuha: "Dhuha",
  dzuhur: "Dzuhur",
  ashar: "Ashar",
  maghrib: "Maghrib",
  isya: "Isya",
  tahajud: "Tahajud",
};

const DEFAULT_SHOLAT_WINDOWS: SholatWindowsMap = {
  subuh: { startMinutes: 4 * 60, endMinutes: 10 * 60 },
  dhuha: { startMinutes: 6 * 60, endMinutes: 11 * 60 + 30 },
  dzuhur: { startMinutes: 11 * 60 + 30, endMinutes: 16 * 60 },
  ashar: { startMinutes: 14 * 60 + 45, endMinutes: 19 * 60 + 30 },
  maghrib: { startMinutes: 17 * 60 + 30, endMinutes: 21 * 60 + 30 },
  isya: { startMinutes: 18 * 60 + 45, endMinutes: 23 * 60 + 59 },
  tahajud: { startMinutes: 1 * 60, endMinutes: 5 * 60 },
};

const VALID_SHOLAT_STATUSES = new Set<string>(["Jamaah", "Munfarid"]);

// ============================================================================
// ENVIRONMENT SECRETS (Server-side only via Deno.env.get)
// ============================================================================
const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") ?? "").trim();
const SUPABASE_ANON_KEY = (Deno.env.get("SUPABASE_ANON_KEY") ?? "").trim();
const SUPABASE_SERVICE_ROLE_KEY = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
const USTADZAH_REG_CODE = (Deno.env.get("USTADZAH_REG_CODE") ?? "").trim();
const RAW_SESSION_SECRET = (Deno.env.get("SESSION_SECRET") ?? "").trim();
const RAW_CRED_KEY = (Deno.env.get("CREDENTIAL_ENCRYPTION_KEY") ?? "").trim();
const ALLOWED_ORIGINS_ENV = (Deno.env.get("ALLOWED_ORIGINS") ?? "").trim();

const SESSION_SECRET =
  RAW_SESSION_SECRET ||
  (RAW_CRED_KEY || SUPABASE_SERVICE_ROLE_KEY
    ? crypto
        .createHash("sha256")
        .update(`mutabaah-session-v1:${RAW_CRED_KEY || SUPABASE_SERVICE_ROLE_KEY}`)
        .digest("hex")
    : crypto.randomBytes(32).toString("hex"));

const CREDENTIAL_KEY_SOURCE =
  RAW_CRED_KEY || RAW_SESSION_SECRET || SUPABASE_SERVICE_ROLE_KEY || SESSION_SECRET;

const CREDENTIAL_AES_KEY = crypto
  .createHash("sha256")
  .update(`mutabaah-cred-v1:${CREDENTIAL_KEY_SOURCE}`)
  .digest();

const supabaseAdmin: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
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

// ============================================================================
// CORS HELPERS (Web, PWA, & Capacitor Android)
// ============================================================================
const STATIC_ALLOWED_ORIGIN_PATTERNS = [
  /^capacitor:\/\/localhost$/i,
  /^ionic:\/\/localhost$/i,
  /^https?:\/\/localhost(?::\d+)?$/i,
  /^https?:\/\/127\.0\.0\.1(?::\d+)?$/i,
  /^https:\/\/[a-z0-9.-]+$/i,
];

function isAllowedOrigin(origin: string): boolean {
  if (!origin) return false;
  if (ALLOWED_ORIGINS_ENV) {
    const customList = ALLOWED_ORIGINS_ENV.split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (customList.includes(origin)) return true;
    // Always allow Capacitor/localhost origins
    return (
      /^capacitor:\/\/localhost$/i.test(origin) ||
      /^ionic:\/\/localhost$/i.test(origin) ||
      /^https?:\/\/localhost(?::\d+)?$/i.test(origin)
    );
  }
  return STATIC_ALLOWED_ORIGIN_PATTERNS.some((re) => re.test(origin));
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const reqOrigin = (req.headers.get("origin") ?? "").trim();
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-requested-with, x-session-token",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store, no-cache, must-revalidate",
  };

  if (reqOrigin && isAllowedOrigin(reqOrigin)) {
    headers["Access-Control-Allow-Origin"] = reqOrigin;
    headers["Access-Control-Allow-Credentials"] = "true";
    headers["Vary"] = "Origin";
  } else if (!reqOrigin) {
    headers["Access-Control-Allow-Origin"] = "capacitor://localhost";
    headers["Vary"] = "Origin";
  }

  return headers;
}

function jsonResponse(
  req: Request,
  body: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(req),
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

// ============================================================================
// CRYPTO & SESSION HELPERS (Scrypt + AES-256-GCM + HS256 JWT)
// ============================================================================
function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(plain, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifySecret(plain: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(plain, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function encryptCredentialPin(pin: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", CREDENTIAL_AES_KEY, iv);
  const enc = Buffer.concat([cipher.update(pin, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `encv1:${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

function decryptCredentialPin(stored: string | null | undefined): string | null {
  if (!stored || !stored.startsWith("encv1:")) return null;
  const parts = stored.split(":");
  if (parts.length !== 4) return null;
  try {
    const iv = Buffer.from(parts[1], "hex");
    const tag = Buffer.from(parts[2], "hex");
    const enc = Buffer.from(parts[3], "hex");
    const decipher = crypto.createDecipheriv("aes-256-gcm", CREDENTIAL_AES_KEY, iv);
    decipher.setAuthTag(tag);
    const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
    return dec.toString("utf8");
  } catch {
    return null;
  }
}

function signSessionToken(
  payload: Omit<SessionPayload, "exp" | "iat">,
): string {
  const headerEncoded = Buffer.from(
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
    "utf8",
  ).toString("base64url");
  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload: SessionPayload = {
    ...payload,
    ...(payload.role === "santri" ? { santri_id: payload.id } : {}),
    iat: nowSec,
    exp: nowSec + SESSION_DURATION_SEC,
  };
  const payloadEncoded = Buffer.from(JSON.stringify(fullPayload), "utf8").toString(
    "base64url",
  );
  const signingInput = `${headerEncoded}.${payloadEncoded}`;
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(signingInput)
    .digest("base64url");
  return `${signingInput}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split(".");
  if (parts.length === 3) {
    const [headerB64, payloadB64, sig] = parts;
    if (!headerB64 || !payloadB64 || !sig) return null;
    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto
      .createHmac("sha256", SESSION_SECRET)
      .update(signingInput)
      .digest("base64url");
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    try {
      const parsed = JSON.parse(
        Buffer.from(payloadB64, "base64url").toString("utf8"),
      ) as SessionPayload;
      if (!parsed.exp) return null;
      const expMs = parsed.exp < 10_000_000_000 ? parsed.exp * 1000 : parsed.exp;
      if (Date.now() > expMs) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  // Backward-compatible 2-part HMAC token format
  if (parts.length === 2) {
    const [encoded, sig] = parts;
    if (!encoded || !sig) return null;
    const expectedSig = crypto
      .createHmac("sha256", SESSION_SECRET)
      .update(encoded)
      .digest("base64url");
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    try {
      const parsed = JSON.parse(
        Buffer.from(encoded, "base64url").toString("utf8"),
      ) as SessionPayload;
      if (!parsed.exp) return null;
      const expMs = parsed.exp < 10_000_000_000 ? parsed.exp * 1000 : parsed.exp;
      if (Date.now() > expMs) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  return null;
}

function verifyRegCode(input: string): boolean {
  if (!USTADZAH_REG_CODE) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(USTADZAH_REG_CODE);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ============================================================================
// GENERAL HELPERS (WIB CLOCK, SHOLAT WINDOWS, ANOMALY ENGINE, DB UTILS)
// ============================================================================
function getWibInfo(date: Date = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) {
    map[part.type] = part.value;
  }
  const hour = Number(map.hour === "24" ? "0" : map.hour);
  const minute = Number(map.minute);
  return {
    tanggal: `${map.year}-${map.month}-${map.day}`,
    jam: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    hour,
    minute,
    totalMinutes: hour * 60 + minute,
    iso: date.toISOString(),
  };
}

function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.floor(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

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
  if (!raw || typeof raw !== "object") return result;
  const obj = raw as Record<string, unknown>;
  for (const key of SHOLAT_KEYS) {
    const slot = obj[key];
    if (!slot || typeof slot !== "object") continue;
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
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const next = cloneDefaultSholatWindows();
  for (const key of SHOLAT_KEYS) {
    const slot = obj[key];
    if (!slot || typeof slot !== "object") return null;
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

function computeAnomalyFlags(log: {
  sholat_data: SholatDataMap;
  edit_count: number;
}): string[] {
  const flags: string[] = [];
  const entries = SHOLAT_KEYS.map((k) => log.sholat_data[k]).filter(
    (v): v is NonNullable<typeof v> => Boolean(v),
  );

  if (entries.some((e) => e.is_late_report)) {
    flags.push("Terlambat Lapor");
  }
  if (log.edit_count > 0) {
    flags.push("Diedit");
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
  if (isBorongan) reasons.push("Borongan Larut Malam");
  if (log.edit_count >= 3) reasons.push("Edit Berulang");
  if (reasons.length > 0) {
    flags.push(`Perlu Dicek: ${reasons.join(", ")}`);
  }

  return flags;
}

function formatKelasKamar(kelas: string, kamar: string): string {
  const k = kelas.trim();
  const km = kamar.trim();
  if (k && km) return `${k} · ${km}`;
  return k || km || "-";
}

function splitKelasKamar(row: {
  kelas?: string | null;
  kamar?: string | null;
  kelas_kamar?: string | null;
}): { kelas: string; kamar: string; kelas_kamar: string } {
  const rawKelas = String(row.kelas || "").trim();
  const rawKamar = String(row.kamar || "").trim();
  if (rawKelas || rawKamar) {
    return {
      kelas: rawKelas,
      kamar: rawKamar,
      kelas_kamar: formatKelasKamar(rawKelas, rawKamar),
    };
  }
  const combined = String(row.kelas_kamar || "").trim();
  const sepMatch = combined.split(/\s*[·|/]\s*/);
  if (sepMatch.length >= 2) {
    const k = sepMatch[0].trim();
    const km = sepMatch.slice(1).join(" ").trim();
    return { kelas: k, kamar: km, kelas_kamar: formatKelasKamar(k, km) };
  }
  return { kelas: combined, kamar: "", kelas_kamar: combined || "-" };
}

function isMissingColumnError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  return err.code === "42703" || /column .* does not exist/i.test(err.message || "");
}

function isMissingTableError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  return (
    err.code === "PGRST205" ||
    err.code === "42P01" ||
    /Could not find the table|relation .* does not exist/i.test(err.message || "")
  );
}

function escapeIlikeLiteral(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

async function ensureUstadzahProfile(
  admin: SupabaseClient,
  adminId: string,
  nama?: string,
  email?: string,
): Promise<void> {
  try {
    const { data: existing } = await admin
      .from("ustadzah_accounts")
      .select("id")
      .eq("id", adminId)
      .maybeSingle();
    if (existing) return;

    let resolvedEmail = (email || "").trim().toLowerCase();
    let resolvedNama = (nama || "").trim();
    if (!resolvedEmail || !resolvedNama) {
      const { data: userRes } = await admin.auth.admin.getUserById(adminId);
      resolvedEmail =
        resolvedEmail ||
        String(userRes?.user?.email || `${adminId}@admin.local`).toLowerCase();
      resolvedNama =
        resolvedNama ||
        String(
          userRes?.user?.user_metadata?.nama ||
            resolvedEmail.split("@")[0] ||
            "Admin",
        ).trim();
    }

    await admin.from("ustadzah_accounts").upsert({
      id: adminId,
      nama: resolvedNama,
      email: resolvedEmail,
    });
  } catch {
    // Ignore if table not created yet; caller handles errors cleanly
  }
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
  const s = String(val || "").trim();
  return UUID_REGEX.test(s) ? s.toLowerCase() : null;
}

async function getAdminSholatWindowsWithMeta(
  admin: SupabaseClient,
  adminId: string,
): Promise<{ windows: SholatWindowsMap; updatedAt: string | null }> {
  try {
    const { data, error } = await admin
      .from("admin_sholat_settings")
      .select("sholat_windows, updated_at")
      .eq("admin_id", adminId)
      .maybeSingle();

    if (!error && data?.sholat_windows) {
      return {
        windows: normalizeSholatWindows(data.sholat_windows),
        updatedAt: (data.updated_at as string | null | undefined) || null,
      };
    }
  } catch {
    // Fallback to auth metadata if table not migrated yet
  }

  try {
    const { data: userRes } = await admin.auth.admin.getUserById(adminId);
    const metaWindows = userRes?.user?.user_metadata?.mutabaah_sholat_windows;
    if (metaWindows) {
      return {
        windows: normalizeSholatWindows(metaWindows),
        updatedAt: null,
      };
    }
  } catch {
    // Fallback to defaults
  }

  return { windows: cloneDefaultSholatWindows(), updatedAt: null };
}

async function getAdminSholatWindows(
  admin: SupabaseClient,
  adminId: string,
): Promise<SholatWindowsMap> {
  const meta = await getAdminSholatWindowsWithMeta(admin, adminId);
  return meta.windows;
}

async function saveAdminSholatWindows(
  admin: SupabaseClient,
  adminId: string,
  windows: SholatWindowsMap,
): Promise<SholatWindowsMap> {
  const normalized = normalizeSholatWindows(windows);
  await ensureUstadzahProfile(admin, adminId);

  let tableSaved = false;
  let metaSaved = false;

  const { error: upsertErr } = await admin.from("admin_sholat_settings").upsert(
    {
      admin_id: adminId,
      sholat_windows: normalized,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "admin_id" },
  );
  if (!upsertErr) {
    tableSaved = true;
  }

  try {
    const { data: userRes } = await admin.auth.admin.getUserById(adminId);
    const currentMeta = (userRes?.user?.user_metadata || {}) as Record<string, unknown>;
    const { error: metaErr } = await admin.auth.admin.updateUserById(adminId, {
      user_metadata: {
        ...currentMeta,
        mutabaah_sholat_windows: normalized,
      },
    });
    if (!metaErr) {
      metaSaved = true;
    }
  } catch {
    // Ignore metadata fallback errors
  }

  if (!tableSaved && !metaSaved) {
    throw new Error("Gagal menyimpan pengaturan jam ke Supabase.");
  }
  return normalized;
}

async function getActiveSantriAdminId(
  admin: SupabaseClient,
  santriId: string,
): Promise<{ active: boolean; adminId: string | null }> {
  const { data } = await admin
    .from("santri_accounts")
    .select("admin_id, is_active")
    .eq("id", santriId)
    .maybeSingle();
  if (!data || !data.is_active) {
    return { active: false, adminId: null };
  }
  return { active: true, adminId: (data.admin_id as string | undefined) || null };
}

function extractBearerToken(req: Request): string {
  const explicit = (req.headers.get("x-session-token") ?? "").trim();
  if (explicit) return explicit;
  const authHeader = (req.headers.get("authorization") ?? "").trim();
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const candidate = authHeader.slice(7).trim();
    const apiKeyHeader = (req.headers.get("apikey") ?? "").trim();
    if (
      candidate &&
      candidate !== SUPABASE_ANON_KEY &&
      candidate !== apiKeyHeader &&
      !candidate.startsWith("sb_publishable_")
    ) {
      return candidate;
    }
  }
  return "";
}

async function authenticateRequest(
  req: Request,
  admin: SupabaseClient,
  requiredRole?: "ustadzah" | "santri",
): Promise<
  | { ok: true; auth: SessionPayload }
  | { ok: false; response: Response }
> {
  const token = extractBearerToken(req);
  if (!token) {
    return {
      ok: false,
      response: jsonResponse(req, { error: "Sesi login diperlukan." }, 401),
    };
  }

  let payload = verifySessionToken(token);

  // Fallback: allow valid Supabase Auth JWT for ustadzah accounts
  if (!payload && requiredRole !== "santri") {
    try {
      const { data: userRes, error } = await admin.auth.getUser(token);
      if (!error && userRes?.user) {
        const u = userRes.user;
        const metaRole = String(u.user_metadata?.role || "").trim();
        const { data: profile } = await admin
          .from("ustadzah_accounts")
          .select("id, nama, email")
          .eq("id", u.id)
          .maybeSingle();

        if (profile || metaRole === "ustadzah") {
          payload = {
            role: "ustadzah",
            id: u.id,
            nama:
              profile?.nama ||
              String(u.user_metadata?.nama || u.email?.split("@")[0] || "Admin"),
            email: (profile?.email || u.email || "").toLowerCase(),
            exp: Math.floor(Date.now() / 1000) + 3600,
          };
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  if (!payload) {
    return {
      ok: false,
      response: jsonResponse(
        req,
        { error: "Sesi tidak valid atau sudah berakhir. Silakan masuk ulang." },
        401,
      ),
    };
  }

  if (requiredRole && payload.role !== requiredRole) {
    return {
      ok: false,
      response: jsonResponse(
        req,
        { error: "Akses ditolak untuk peran akun ini." },
        403,
      ),
    };
  }

  return { ok: true, auth: payload };
}

function normalizeRoutePath(reqUrl: string): string {
  const url = new URL(reqUrl);
  let p = url.pathname;
  p = p.replace(/^\/functions\/v1\/ibadah-api/, "");
  p = p.replace(/^\/ibadah-api/, "");
  p = p.replace(/^\/api(?=\/|$)/, "");
  if (!p.startsWith("/")) p = `/${p}`;
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p;
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const text = await req.text();
    if (!text.trim()) return {};
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

// ============================================================================
// MAIN ROUTER
// ============================================================================
Deno.serve(async (req: Request) => {
  if (req.method.toUpperCase() === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: buildCorsHeaders(req),
    });
  }

  if (!supabaseAdmin) {
    return jsonResponse(
      req,
      { error: "Konfigurasi SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum lengkap di Edge Function." },
      500,
    );
  }

  const admin = supabaseAdmin;
  const method = req.method.toUpperCase();
  const route = normalizeRoutePath(req.url);
  const url = new URL(req.url);

  try {
    // ------------------------------------------------------------------------
    // SYSTEM & CLOCK
    // ------------------------------------------------------------------------
    if (method === "GET" && route === "/system/status") {
      const wib = getWibInfo();
      const { error } = await admin.from("santri_accounts").select("id").limit(1);
      return jsonResponse(req, {
        tanggal_wib: wib.tanggal,
        jam_wib: wib.jam,
        iso: wib.iso,
        mode: "supabase",
        supabase_tables_ready: !error,
        reg_code_configured: Boolean(USTADZAH_REG_CODE),
      });
    }

    // ------------------------------------------------------------------------
    // AUTH: SETUP REG CODE, REGISTER, LOGIN, ME, LOGOUT
    // ------------------------------------------------------------------------
    if (method === "POST" && route === "/auth/ustadzah/setup-reg-code") {
      if (USTADZAH_REG_CODE) {
        return jsonResponse(
          req,
          { error: "Kode kunci Admin sudah dikonfigurasi di Supabase Secrets." },
          409,
        );
      }
      return jsonResponse(
        req,
        {
          error:
            "Atur USTADZAH_REG_CODE di Supabase Edge Function Secrets (supabase secrets set USTADZAH_REG_CODE=...) sebelum mendaftarkan Admin.",
        },
        400,
      );
    }

    if (method === "POST" && route === "/auth/ustadzah/register") {
      const body = await readJsonBody(req);
      const nama = String(body.nama || "").trim();
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const regCode = String(body.regCode || "").trim();

      if (!nama || !email || password.length < 6 || !regCode) {
        return jsonResponse(
          req,
          { error: "Lengkapi nama, email, password (min 6 karakter), dan kode kunci." },
          400,
        );
      }

      if (!USTADZAH_REG_CODE) {
        return jsonResponse(
          req,
          { error: "Kode kunci Admin (USTADZAH_REG_CODE) belum diatur di Supabase Secrets." },
          400,
        );
      }

      if (!verifyRegCode(regCode)) {
        return jsonResponse(req, { error: "Kode kunci Admin tidak valid." }, 403);
      }

      const { data: created, error: authErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { nama, role: "ustadzah" },
      });

      if (authErr || !created.user) {
        const msg = authErr?.message || "";
        if (/already|registered|exists/i.test(msg)) {
          return jsonResponse(
            req,
            { error: "Email admin sudah terdaftar di Supabase Auth." },
            409,
          );
        }
        return jsonResponse(
          req,
          { error: msg || "Gagal mendaftar di Supabase Auth." },
          400,
        );
      }

      const { error: dbErr } = await admin.from("ustadzah_accounts").upsert({
        id: created.user.id,
        nama,
        email,
      });
      if (dbErr) {
        return jsonResponse(req, { error: "Gagal menyimpan profil admin." }, 400);
      }

      const token = signSessionToken({
        role: "ustadzah",
        id: created.user.id,
        nama,
        email,
      });

      let supabaseAccessToken: string | undefined;
      try {
        const authClient = createSupabaseAuthClient();
        const { data: signInData } = await authClient.auth.signInWithPassword({
          email,
          password,
        });
        supabaseAccessToken = signInData?.session?.access_token;
      } catch {
        // Optional Realtime JWT
      }

      return jsonResponse(req, {
        token,
        user: { role: "ustadzah", id: created.user.id, nama, email },
        mode: "supabase",
        ...(supabaseAccessToken ? { supabase_access_token: supabaseAccessToken } : {}),
      });
    }

    if (method === "POST" && route === "/auth/ustadzah/login") {
      const body = await readJsonBody(req);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");

      if (!email || !password) {
        return jsonResponse(
          req,
          { error: "Email dan password wajib diisi." },
          400,
        );
      }

      const authClient = createSupabaseAuthClient();
      const { data: authData, error: authErr } =
        await authClient.auth.signInWithPassword({ email, password });

      if (authErr || !authData.user) {
        if (authErr?.message && /confirm/i.test(authErr.message)) {
          return jsonResponse(
            req,
            {
              error:
                "Email belum diverifikasi. Silakan buka tautan verifikasi di kotak masuk email Anda.",
            },
            401,
          );
        }
        return jsonResponse(
          req,
          { error: "Email atau password Admin salah." },
          401,
        );
      }

      const metaNama = String(authData.user.user_metadata?.nama || "").trim();
      const metaRole = String(authData.user.user_metadata?.role || "").trim();
      const resolvedEmail = (authData.user.email || email).toLowerCase();

      const { data: profile } = await admin
        .from("ustadzah_accounts")
        .select("id, nama, email")
        .eq("id", authData.user.id)
        .maybeSingle();

      let resolvedNama = profile?.nama || metaNama;
      if (!profile) {
        if (metaRole !== "ustadzah") {
          return jsonResponse(
            req,
            { error: "Akun ini bukan akun Admin terdaftar." },
            403,
          );
        }
        resolvedNama = resolvedNama || resolvedEmail.split("@")[0];
        await admin.from("ustadzah_accounts").upsert({
          id: authData.user.id,
          nama: resolvedNama,
          email: resolvedEmail,
        });
      }

      const token = signSessionToken({
        role: "ustadzah",
        id: authData.user.id,
        nama: resolvedNama,
        email: resolvedEmail,
      });

      return jsonResponse(req, {
        token,
        user: {
          role: "ustadzah",
          id: authData.user.id,
          nama: resolvedNama,
          email: resolvedEmail,
        },
        mode: "supabase",
        ...(authData.session?.access_token
          ? { supabase_access_token: authData.session.access_token }
          : {}),
      });
    }

    if (method === "POST" && route === "/auth/santri/login") {
      const body = await readJsonBody(req);
      const namaInput = String(body.nama_lengkap || "").trim().toLowerCase();
      const pin = String(body.pin || "").trim();

      if (!namaInput || !/^\d{4,6}$/.test(pin)) {
        return jsonResponse(
          req,
          { error: "Masukkan nama lengkap dan PIN angka 4–6 digit." },
          400,
        );
      }

      const nowIso = new Date().toISOString();
      const namaPattern = escapeIlikeLiteral(namaInput);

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

      const primary = await admin
        .from("santri_accounts")
        .select("id, admin_id, nama_lengkap, kelas, kamar, kelas_kamar, pin_hash, is_active")
        .eq("is_active", true)
        .ilike("nama_lengkap", namaPattern);

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await admin
          .from("santri_accounts")
          .select("id, admin_id, nama_lengkap, kelas_kamar, pin_hash, is_active")
          .eq("is_active", true)
          .ilike("nama_lengkap", namaPattern);
        if (fallback.error) {
          return jsonResponse(
            req,
            { error: "Nama santri atau PIN tidak sesuai." },
            401,
          );
        }
        candidates = fallback.data;
      } else if (primary.error) {
        return jsonResponse(
          req,
          { error: "Nama santri atau PIN tidak sesuai." },
          401,
        );
      } else {
        candidates = primary.data;
      }

      if (!candidates || candidates.length === 0) {
        return jsonResponse(
          req,
          { error: "Nama santri atau PIN tidak sesuai." },
          401,
        );
      }

      const matches = candidates.filter((s) => verifySecret(pin, s.pin_hash));
      if (matches.length === 0) {
        return jsonResponse(
          req,
          { error: "Nama santri atau PIN tidak sesuai." },
          401,
        );
      }
      if (matches.length > 1) {
        return jsonResponse(
          req,
          {
            error:
              "Terdapat lebih dari satu akun dengan nama dan PIN yang sama. Hubungi Admin kamar Anda untuk membedakan PIN.",
          },
          409,
        );
      }

      const matched = matches[0];
      const kk = splitKelasKamar(matched);

      await admin
        .from("santri_accounts")
        .update({ last_login_at: nowIso })
        .eq("id", matched.id);

      const token = signSessionToken({
        role: "santri",
        id: matched.id,
        admin_id: matched.admin_id || undefined,
        nama: matched.nama_lengkap,
        kelas: kk.kelas,
        kamar: kk.kamar,
        kelas_kamar: kk.kelas_kamar,
      });

      return jsonResponse(req, {
        token,
        user: {
          role: "santri",
          id: matched.id,
          admin_id: matched.admin_id || undefined,
          nama: matched.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          kelas_kamar: kk.kelas_kamar,
        },
        mode: "supabase",
      });
    }

    if (method === "GET" && route === "/auth/me") {
      const check = await authenticateRequest(req, admin);
      if (!check.ok) return check.response;
      const auth = check.auth;

      if (auth.role === "santri") {
        let santri: {
          id: string;
          admin_id?: string | null;
          nama_lengkap: string;
          kelas?: string | null;
          kamar?: string | null;
          kelas_kamar: string;
          is_active: boolean;
        } | null = null;

        const primary = await admin
          .from("santri_accounts")
          .select("id, admin_id, nama_lengkap, kelas, kamar, kelas_kamar, is_active")
          .eq("id", auth.id)
          .maybeSingle();

        if (primary.error && isMissingColumnError(primary.error)) {
          const fallback = await admin
            .from("santri_accounts")
            .select("id, admin_id, nama_lengkap, kelas_kamar, is_active")
            .eq("id", auth.id)
            .maybeSingle();
          santri = fallback.data;
        } else {
          santri = primary.data;
        }

        if (!santri || !santri.is_active) {
          return jsonResponse(
            req,
            { error: "Akun santri tidak aktif atau tidak ditemukan." },
            401,
          );
        }

        const kk = splitKelasKamar(santri);
        return jsonResponse(req, {
          user: {
            role: "santri",
            id: santri.id,
            admin_id: santri.admin_id || undefined,
            nama: santri.nama_lengkap,
            kelas: kk.kelas,
            kamar: kk.kamar,
            kelas_kamar: kk.kelas_kamar,
          },
          mode: "supabase",
        });
      }

      return jsonResponse(req, {
        user: {
          role: "ustadzah",
          id: auth.id,
          nama: auth.nama,
          email: auth.email,
        },
        mode: "supabase",
      });
    }

    if (method === "POST" && route === "/auth/logout") {
      return jsonResponse(req, { ok: true });
    }

    // ------------------------------------------------------------------------
    // SANTRI DELTA SYNC & DAILY LOGS (SCOPED STRICTLY TO santri_id)
    // ------------------------------------------------------------------------
    if (method === "GET" && route === "/santri/sync/delta") {
      const check = await authenticateRequest(req, admin, "santri");
      if (!check.ok) return check.response;

      const santriId = check.auth.id;
      const wib = getWibInfo();
      const rawMode = String(url.searchParams.get("mode") || "").trim().toLowerCase();
      const sinceParam = String(url.searchParams.get("since") || "").trim();
      const sinceDate = sinceParam ? new Date(sinceParam) : null;
      const hasValidSince = Boolean(sinceDate && !Number.isNaN(sinceDate.getTime()));
      const mode: "full" | "delta" =
        rawMode === "full" || !hasValidSince ? "full" : "delta";
      const windowDays = Math.min(90, Math.max(7, Number(url.searchParams.get("windowDays")) || 30));
      const limit = Math.min(150, Math.max(1, Number(url.searchParams.get("limit")) || 60));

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

      const sPrimary = await admin
        .from("santri_accounts")
        .select(
          "id, admin_id, uuid, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at, updated_at",
        )
        .eq("id", santriId)
        .maybeSingle();

      if (sPrimary.error && isMissingColumnError(sPrimary.error)) {
        const sFallback = await admin
          .from("santri_accounts")
          .select(
            "id, admin_id, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at",
          )
          .eq("id", santriId)
          .maybeSingle();
        santriRow = sFallback.data;
      } else {
        santriRow = sPrimary.data;
      }

      if (!santriRow || !santriRow.is_active) {
        return jsonResponse(
          req,
          { error: "Akun santri tidak aktif atau telah dihapus." },
          401,
        );
      }

      const adminId = santriRow.admin_id;
      const windowsMeta = adminId
        ? await getAdminSholatWindowsWithMeta(admin, adminId)
        : { windows: cloneDefaultSholatWindows(), updatedAt: null };

      const minTanggal = shiftWibDateStr(wib.tanggal, -(windowDays - 1));
      const sinceIso = hasValidSince ? sinceDate!.toISOString() : "";

      const runLogQuery = async (withExtraCols: boolean) => {
        const cols = withExtraCols
          ? "id, admin_id, uuid, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags"
          : "id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags";
        let q = admin.from("daily_logs").select(cols).eq("santri_id", santriId);
        if (mode === "delta") {
          q = q
            .gte("updated_at", sinceIso)
            .order("updated_at", { ascending: true })
            .limit(limit);
        } else {
          q = q
            .gte("tanggal", minTanggal)
            .order("tanggal", { ascending: false })
            .limit(limit);
        }
        return await q;
      };

      let logItems: DailyLogRow[] = [];
      const lPrimary = await runLogQuery(true);
      if (lPrimary.error && isMissingColumnError(lPrimary.error)) {
        const lFallback = await runLogQuery(false);
        if (lFallback.error) {
          return jsonResponse(req, { error: "Gagal sinkronisasi laporan santri." }, 500);
        }
        logItems = ((lFallback.data || []) as DailyLogRow[]).map((r) => ({
          ...r,
          admin_id: adminId,
          uuid: r.uuid || r.id,
        }));
      } else if (lPrimary.error) {
        return jsonResponse(req, { error: "Gagal sinkronisasi laporan santri." }, 500);
      } else {
        logItems = (lPrimary.data || []) as DailyLogRow[];
      }

      const kk = splitKelasKamar(santriRow);
      let maxUpdatedMs = new Date(wib.iso).getTime();
      const allTimestamps: string[] = [
        ...(santriRow.updated_at ? [santriRow.updated_at] : []),
        ...(windowsMeta.updatedAt ? [windowsMeta.updatedAt] : []),
        ...logItems.map((l) => l.updated_at),
      ];
      let latestRecordMs = 0;
      for (const ts of allTimestamps) {
        const t = new Date(ts).getTime();
        if (!Number.isNaN(t) && t > latestRecordMs) latestRecordMs = t;
      }
      const deltaCursor =
        latestRecordMs > 0 && latestRecordMs <= maxUpdatedMs
          ? new Date(latestRecordMs).toISOString()
          : wib.iso;

      return jsonResponse(req, {
        mode,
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
        sholat_windows: windowsMeta.windows,
        sholat_windows_updated_at: windowsMeta.updatedAt,
      });
    }

    if (method === "GET" && route === "/santri/today") {
      const check = await authenticateRequest(req, admin, "santri");
      if (!check.ok) return check.response;

      const wib = getWibInfo();
      const santriId = check.auth.id;

      const { data: sData } = await admin
        .from("santri_accounts")
        .select("admin_id, is_active")
        .eq("id", santriId)
        .maybeSingle();

      if (!sData || !sData.is_active) {
        return jsonResponse(
          req,
          { error: "Akun santri tidak aktif atau telah dihapus." },
          401,
        );
      }

      const { data: logRow, error } = await admin
        .from("daily_logs")
        .select(
          "id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags",
        )
        .eq("santri_id", santriId)
        .eq("tanggal", wib.tanggal)
        .maybeSingle();

      if (error) {
        return jsonResponse(req, { error: "Gagal memuat laporan hari ini." }, 500);
      }

      const adminId = sData.admin_id as string | undefined;
      const sholatWindows = adminId
        ? await getAdminSholatWindows(admin, adminId)
        : cloneDefaultSholatWindows();

      return jsonResponse(req, {
        tanggal_wib: wib.tanggal,
        jam_wib: wib.jam,
        wib_minutes: wib.totalMinutes,
        server_now_iso: wib.iso,
        admin_id: adminId || null,
        sholat_windows: sholatWindows,
        log: (logRow as DailyLogRow | null) || null,
      });
    }

    if (method === "GET" && route === "/santri/history") {
      const check = await authenticateRequest(req, admin, "santri");
      if (!check.ok) return check.response;

      const santriId = check.auth.id;
      const limit = Math.min(Number(url.searchParams.get("limit")) || 14, 30);

      const santriState = await getActiveSantriAdminId(admin, santriId);
      if (!santriState.active) {
        return jsonResponse(
          req,
          { error: "Akun santri tidak aktif atau telah dihapus." },
          401,
        );
      }

      const { data, error } = await admin
        .from("daily_logs")
        .select(
          "id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags",
        )
        .eq("santri_id", santriId)
        .order("tanggal", { ascending: false })
        .limit(limit);

      if (error) {
        return jsonResponse(req, { error: "Gagal memuat riwayat santri." }, 500);
      }
      return jsonResponse(req, { items: (data || []) as DailyLogRow[] });
    }

    if (method === "PUT" && route === "/santri/daily-log") {
      const check = await authenticateRequest(req, admin, "santri");
      if (!check.ok) return check.response;

      const santriId = check.auth.id;
      const now = new Date();
      const wib = getWibInfo(now);

      const santriState = await getActiveSantriAdminId(admin, santriId);
      if (!santriState.active) {
        return jsonResponse(
          req,
          { error: "Akun santri tidak aktif atau telah dihapus." },
          401,
        );
      }

      const sholatWindows = santriState.adminId
        ? await getAdminSholatWindows(admin, santriState.adminId)
        : cloneDefaultSholatWindows();

      const body = await readJsonBody(req);
      const clientUuid = normalizeUuid(body.uuid || body.client_mutation_id);
      const incomingSholat = (body.sholat_statuses || {}) as Partial<
        Record<SholatKey, SholatStatus>
      >;

      const { data: existingData } = await admin
        .from("daily_logs")
        .select(
          "id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags",
        )
        .eq("santri_id", santriId)
        .eq("tanggal", wib.tanggal)
        .maybeSingle();

      const existing = (existingData as DailyLogRow | null) || null;

      if (!existing) {
        const sholatData: SholatDataMap = {};
        for (const k of SHOLAT_KEYS) {
          const status = incomingSholat[k];
          if (status && VALID_SHOLAT_STATUSES.has(status)) {
            const win = sholatWindows[k];
            if (wib.totalMinutes < win.startMinutes) {
              return jsonResponse(
                req,
                {
                  error: `Belum waktunya melapor Sholat ${SHOLAT_LABELS[k]}. Rentang waktu melapor: ${formatMinutesToHHMM(win.startMinutes)} – ${formatMinutesToHHMM(win.endMinutes)} WIB.`,
                },
                400,
              );
            }
            if (wib.totalMinutes > win.endMinutes) {
              return jsonResponse(
                req,
                {
                  error: `Waktu melapor Sholat ${SHOLAT_LABELS[k]} sudah habis (batas ${formatMinutesToHHMM(win.endMinutes)} WIB) dan tercatat Tidak Melapor.`,
                },
                400,
              );
            }
            sholatData[k] = {
              status,
              reported_at: wib.iso,
              is_late_report: false,
            };
          }
        }

        if (Object.keys(sholatData).length === 0) {
          return jsonResponse(
            req,
            { error: "Pilih minimal satu waktu sholat yang sedang dibuka (Jamaah atau Munfarid)." },
            400,
          );
        }

        const anomalyFlags = computeAnomalyFlags({
          sholat_data: sholatData,
          edit_count: 0,
        });

        const baseNewLog = {
          santri_id: santriId,
          tanggal: wib.tanggal,
          sholat_data: sholatData,
          submitted_at: wib.iso,
          updated_at: wib.iso,
          edit_count: 0,
          anomaly_flags: anomalyFlags,
        };

        const primaryInsert = await admin
          .from("daily_logs")
          .upsert(
            {
              ...baseNewLog,
              ...(santriState.adminId ? { admin_id: santriState.adminId } : {}),
              ...(clientUuid ? { uuid: clientUuid } : {}),
            },
            { onConflict: "santri_id,tanggal" },
          )
          .select(
            "id, admin_id, uuid, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags",
          )
          .single();

        let savedInserted = primaryInsert.data as DailyLogRow | null;
        if (primaryInsert.error && isMissingColumnError(primaryInsert.error)) {
          const fallbackInsert = await admin
            .from("daily_logs")
            .upsert(baseNewLog, { onConflict: "santri_id,tanggal" })
            .select(
              "id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags",
            )
            .single();
          if (fallbackInsert.error || !fallbackInsert.data) {
            return jsonResponse(
              req,
              { error: "Gagal menyimpan laporan sholat." },
              500,
            );
          }
          savedInserted = fallbackInsert.data as DailyLogRow;
        } else if (primaryInsert.error || !savedInserted) {
          return jsonResponse(
            req,
            { error: "Gagal menyimpan laporan sholat." },
            500,
          );
        }

        return jsonResponse(req, {
          log: {
            ...savedInserted,
            admin_id: savedInserted.admin_id || santriState.adminId || undefined,
            uuid: savedInserted.uuid || savedInserted.id,
          },
          server_now_iso: wib.iso,
          sholat_windows: sholatWindows,
        });
      }

      // Existing log update: allow unfilled slots strictly within their window, disallow editing already-reported slots (1x only)
      const auditEntries: Omit<AuditHistoryItem, "id">[] = [];
      const nextSholatData: SholatDataMap = { ...existing.sholat_data };
      let hasChanges = false;

      for (const k of SHOLAT_KEYS) {
        const incoming = incomingSholat[k];
        const prevSlot = existing.sholat_data[k];
        const win = sholatWindows[k];

        if (!prevSlot && incoming && VALID_SHOLAT_STATUSES.has(incoming)) {
          if (wib.totalMinutes < win.startMinutes) {
            return jsonResponse(
              req,
              {
                error: `Belum waktunya melapor Sholat ${SHOLAT_LABELS[k]}. Rentang waktu melapor: ${formatMinutesToHHMM(win.startMinutes)} – ${formatMinutesToHHMM(win.endMinutes)} WIB.`,
              },
              400,
            );
          }
          if (wib.totalMinutes > win.endMinutes) {
            return jsonResponse(
              req,
              {
                error: `Waktu melapor Sholat ${SHOLAT_LABELS[k]} sudah habis (batas ${formatMinutesToHHMM(win.endMinutes)} WIB) dan tercatat Tidak Melapor.`,
              },
              400,
            );
          }
          nextSholatData[k] = {
            status: incoming,
            reported_at: wib.iso,
            is_late_report: false,
          };
          hasChanges = true;
        } else if (
          prevSlot &&
          incoming &&
          VALID_SHOLAT_STATUSES.has(incoming) &&
          incoming !== prevSlot.status
        ) {
          return jsonResponse(
            req,
            {
              error: `Laporan Sholat ${SHOLAT_LABELS[k]} sudah dikirim dan hanya dapat dilaporkan satu kali.`,
            },
            403,
          );
        }
      }

      if (!hasChanges) {
        return jsonResponse(req, {
          log: {
            ...existing,
            admin_id: existing.admin_id || santriState.adminId || undefined,
            uuid: existing.uuid || existing.id,
          },
          server_now_iso: wib.iso,
          sholat_windows: sholatWindows,
        });
      }

      const updatedEditCount =
        existing.edit_count + (auditEntries.length > 0 ? 1 : 0);
      const updatedFlags = computeAnomalyFlags({
        sholat_data: nextSholatData,
        edit_count: updatedEditCount,
      });

      const primaryUpd = await admin
        .from("daily_logs")
        .update({
          sholat_data: nextSholatData,
          updated_at: wib.iso,
          edit_count: updatedEditCount,
          anomaly_flags: updatedFlags,
        })
        .eq("id", existing.id)
        .eq("santri_id", santriId)
        .select(
          "id, admin_id, uuid, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags",
        )
        .single();

      let savedUpdated = primaryUpd.data as DailyLogRow | null;
      if (primaryUpd.error && isMissingColumnError(primaryUpd.error)) {
        const fallbackUpd = await admin
          .from("daily_logs")
          .update({
            sholat_data: nextSholatData,
            updated_at: wib.iso,
            edit_count: updatedEditCount,
            anomaly_flags: updatedFlags,
          })
          .eq("id", existing.id)
          .eq("santri_id", santriId)
          .select(
            "id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags",
          )
          .single();
        if (fallbackUpd.error || !fallbackUpd.data) {
          return jsonResponse(req, { error: "Gagal memperbarui laporan." }, 500);
        }
        savedUpdated = fallbackUpd.data as DailyLogRow;
      } else if (primaryUpd.error || !savedUpdated) {
        return jsonResponse(req, { error: "Gagal memperbarui laporan." }, 500);
      }

      if (auditEntries.length > 0) {
        await admin.from("log_audit_history").insert(auditEntries);
      }

      return jsonResponse(req, {
        log: {
          ...savedUpdated,
          admin_id: savedUpdated.admin_id || santriState.adminId || undefined,
          uuid: savedUpdated.uuid || savedUpdated.id,
        },
        server_now_iso: wib.iso,
        sholat_windows: sholatWindows,
      });
    }

    // ------------------------------------------------------------------------
    // USTADZAH (ADMIN): DELTA & INITIAL WINDOW SYNC (HEMAT EGRESS)
    // ------------------------------------------------------------------------
    if (method === "GET" && route === "/ustadzah/sync/delta") {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;

      const adminId = check.auth.id;
      const wib = getWibInfo();
      const rawMode = String(url.searchParams.get("mode") || "").trim().toLowerCase();
      const sinceParam = String(url.searchParams.get("since") || "").trim();
      const sinceDate = sinceParam ? new Date(sinceParam) : null;
      const hasValidSince = Boolean(sinceDate && !Number.isNaN(sinceDate.getTime()));
      const mode: "full" | "delta" =
        rawMode === "full" || !hasValidSince ? "full" : "delta";
      const windowDays = Math.min(90, Math.max(7, Number(url.searchParams.get("windowDays")) || 45));
      const limit = Math.min(250, Math.max(1, Number(url.searchParams.get("limit")) || 180));
      const sinceIso = hasValidSince ? sinceDate!.toISOString() : "";
      const minTanggal = shiftWibDateStr(wib.tanggal, -(windowDays - 1));

      const windowsMeta = await getAdminSholatWindowsWithMeta(admin, adminId);

      // 1. Fetch santri rows (narrow columns)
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
          ? "id, admin_id, uuid, nama_lengkap, kelas, kamar, kelas_kamar, pin_encrypted, parent_pin_hash, is_active, last_login_at, created_at, updated_at"
          : "id, admin_id, nama_lengkap, kelas_kamar, parent_pin_hash, is_active, last_login_at, created_at";
        let q = admin.from("santri_accounts").select(cols).eq("admin_id", adminId);
        if (withUpdatedCol && mode === "delta") {
          q = q
            .gte("updated_at", sinceIso)
            .order("updated_at", { ascending: true })
            .limit(limit);
        } else {
          q = q.order("nama_lengkap", { ascending: true }).limit(500);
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
          return jsonResponse(req, { error: "Gagal sinkronisasi data santri." }, 500);
        }
        santriRaw = (sFallback.data || []) as RawSantriDeltaRow[];
      } else if (sPrimary.error) {
        return jsonResponse(req, { error: "Gagal sinkronisasi data santri." }, 500);
      } else {
        santriRaw = (sPrimary.data || []) as RawSantriDeltaRow[];
      }

      const santriItems = santriRaw.map((row) => {
        const kk = splitKelasKamar(row);
        const enc =
          row.pin_encrypted ||
          (row.parent_pin_hash?.startsWith("encv1:") ? row.parent_pin_hash : null);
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

      // 2. Fetch daily_logs (filtered by admin_id if available, else owned santri IDs)
      const runLogsByAdmin = async () => {
        let q = admin
          .from("daily_logs")
          .select(
            "id, admin_id, uuid, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags",
          )
          .eq("admin_id", adminId);
        if (mode === "delta") {
          q = q
            .gte("updated_at", sinceIso)
            .order("updated_at", { ascending: true })
            .limit(limit);
        } else {
          q = q
            .gte("tanggal", minTanggal)
            .order("tanggal", { ascending: false })
            .limit(500);
        }
        return await q;
      };

      let logItems: DailyLogRow[] = [];
      let usedAdminLogFilter = true;
      const lPrimary = await runLogsByAdmin();
      if (lPrimary.error && isMissingColumnError(lPrimary.error)) {
        usedAdminLogFilter = false;
        let ownedIds: string[] = [];
        if (santriHasUpdatedCol && mode === "delta") {
          const { data: idRows } = await admin
            .from("santri_accounts")
            .select("id")
            .eq("admin_id", adminId);
          ownedIds = (idRows || []).map((r) => String(r.id));
        } else {
          ownedIds = santriItems.map((s) => s.id);
        }

        if (ownedIds.length > 0) {
          let lq = admin
            .from("daily_logs")
            .select(
              "id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags",
            )
            .in("santri_id", ownedIds);
          if (mode === "delta") {
            lq = lq
              .gte("updated_at", sinceIso)
              .order("updated_at", { ascending: true })
              .limit(limit);
          } else {
            lq = lq
              .gte("tanggal", minTanggal)
              .order("tanggal", { ascending: false })
              .limit(500);
          }
          const lFallback = await lq;
          if (lFallback.error) {
            return jsonResponse(req, { error: "Gagal sinkronisasi laporan harian." }, 500);
          }
          logItems = ((lFallback.data || []) as DailyLogRow[]).map((r) => ({
            ...r,
            admin_id: adminId,
            uuid: r.uuid || r.id,
          }));
        }
      } else if (lPrimary.error) {
        return jsonResponse(req, { error: "Gagal sinkronisasi laporan harian." }, 500);
      } else {
        logItems = (lPrimary.data || []) as DailyLogRow[];
      }

      const nowMs = new Date(wib.iso).getTime();
      let latestMs = 0;
      const tsList: string[] = [
        ...(windowsMeta.updatedAt ? [windowsMeta.updatedAt] : []),
        ...santriItems.map((s) => s.updated_at || s.created_at),
        ...logItems.map((l) => l.updated_at),
      ];
      for (const ts of tsList) {
        const ms = new Date(ts).getTime();
        if (!Number.isNaN(ms) && ms > latestMs) latestMs = ms;
      }
      const deltaCursor =
        latestMs > 0 && latestMs <= nowMs
          ? new Date(latestMs).toISOString()
          : wib.iso;

      return jsonResponse(req, {
        mode,
        server_now_iso: wib.iso,
        tanggal_wib_hari_ini: wib.tanggal,
        delta_cursor: deltaCursor,
        used_tenant_column: usedAdminLogFilter,
        santri_items: santriItems,
        log_items: logItems,
        sholat_windows: windowsMeta.windows,
        sholat_windows_updated_at: windowsMeta.updatedAt,
        ...(mode === "full"
          ? {
              all_santri_ids: santriItems.map((s) => s.id),
              active_santri_ids: santriItems.filter((s) => s.is_active).map((s) => s.id),
            }
          : {}),
      });
    }

    // ------------------------------------------------------------------------
    // USTADZAH (ADMIN): SHOLAT WINDOWS
    // ------------------------------------------------------------------------
    if (method === "GET" && route === "/ustadzah/sholat-windows") {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;
      const windows = await getAdminSholatWindows(admin, check.auth.id);
      return jsonResponse(req, { sholat_windows: windows });
    }

    if (method === "PUT" && route === "/ustadzah/sholat-windows") {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;
      const body = await readJsonBody(req);
      const sanitized = sanitizeSholatWindowsStrict(body.sholat_windows);
      if (!sanitized) {
        return jsonResponse(
          req,
          {
            error:
              "Jadwal tidak valid. Pastikan jam mulai lebih awal daripada batas akhir (00:00 - 23:59 WIB) untuk semua 7 waktu sholat.",
          },
          400,
        );
      }
      const saved = await saveAdminSholatWindows(admin, check.auth.id, sanitized);
      return jsonResponse(req, { sholat_windows: saved });
    }

    // ------------------------------------------------------------------------
    // USTADZAH (ADMIN): CALENDAR MONTH SUMMARY & DAILY LOGS
    // ------------------------------------------------------------------------
    if (method === "GET" && route === "/ustadzah/logs/month") {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;

      const adminId = check.auth.id;
      const wib = getWibInfo();
      const [wibYearStr, wibMonthStr] = wib.tanggal.split("-");
      const year = Number(url.searchParams.get("year")) || Number(wibYearStr);
      const month = Number(url.searchParams.get("month")) || Number(wibMonthStr);

      if (
        !Number.isInteger(year) ||
        year < 2020 ||
        year > 2100 ||
        !Number.isInteger(month) ||
        month < 1 ||
        month > 12
      ) {
        return jsonResponse(
          req,
          { error: "Parameter bulan atau tahun tidak valid." },
          400,
        );
      }

      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const mm = String(month).padStart(2, "0");
      const startDate = `${year}-${mm}-01`;
      const endDate = `${year}-${mm}-${String(lastDay).padStart(2, "0")}`;

      const { data: sRows, error: sErr } = await admin
        .from("santri_accounts")
        .select("id")
        .eq("admin_id", adminId)
        .eq("is_active", true);

      if (sErr) {
        return jsonResponse(req, { error: "Gagal memuat data santri." }, 500);
      }

      const ownedSantriIds = (sRows || []).map((s) => String(s.id));
      let monthLogs: { tanggal: string; santri_id: string; anomaly_flags: string[] }[] = [];

      if (ownedSantriIds.length > 0) {
        const { data: lRows, error: lErr } = await admin
          .from("daily_logs")
          .select("tanggal, santri_id, anomaly_flags")
          .gte("tanggal", startDate)
          .lte("tanggal", endDate)
          .in("santri_id", ownedSantriIds);

        if (lErr) {
          return jsonResponse(req, { error: "Gagal memuat ringkasan kalender." }, 500);
        }
        monthLogs = (lRows || []) as {
          tanggal: string;
          santri_id: string;
          anomaly_flags: string[];
        }[];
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
        if (row.anomaly_flags?.some((f) => f.startsWith("Terlambat Lapor"))) {
          existing.terlambatCount += 1;
        }
        if (row.anomaly_flags?.some((f) => f.startsWith("Perlu Dicek"))) {
          existing.anomaliCount += 1;
        }
        byDate.set(row.tanggal, existing);
      }

      const days = Array.from(byDate.values()).sort((a, b) =>
        a.tanggal.localeCompare(b.tanggal),
      );
      return jsonResponse(req, {
        year,
        month,
        tanggal_wib_hari_ini: wib.tanggal,
        totalSantriAktif: ownedSantriIds.length,
        days,
      });
    }

    if (method === "GET" && route === "/ustadzah/logs") {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;

      const adminId = check.auth.id;
      const wib = getWibInfo();
      const rawTanggal = String(url.searchParams.get("tanggal") || wib.tanggal).slice(0, 10);
      const tanggal = /^\d{4}-\d{2}-\d{2}$/.test(rawTanggal) ? rawTanggal : wib.tanggal;
      const kelasFilter = String(url.searchParams.get("kelas") || "").trim();
      const statusFilter = String(url.searchParams.get("status") || "semua").trim();
      const search = String(url.searchParams.get("search") || "").trim().toLowerCase();
      const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
      const pageSize = Math.min(500, Math.max(1, Number(url.searchParams.get("pageSize")) || 100));

      let sRowsRaw: Array<{
        id: string;
        nama_lengkap: string;
        kelas?: string | null;
        kamar?: string | null;
        kelas_kamar: string;
      }> | null = null;

      const primary = await admin
        .from("santri_accounts")
        .select("id, nama_lengkap, kelas, kamar, kelas_kamar")
        .eq("admin_id", adminId)
        .eq("is_active", true)
        .order("nama_lengkap", { ascending: true });

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await admin
          .from("santri_accounts")
          .select("id, nama_lengkap, kelas_kamar")
          .eq("admin_id", adminId)
          .eq("is_active", true)
          .order("nama_lengkap", { ascending: true });
        if (fallback.error) {
          return jsonResponse(req, { error: "Gagal memuat data santri." }, 500);
        }
        sRowsRaw = fallback.data;
      } else if (primary.error) {
        return jsonResponse(req, { error: "Gagal memuat data santri." }, 500);
      } else {
        sRowsRaw = primary.data;
      }

      const allSantri = (sRowsRaw || []).map((s) => {
        const kk = splitKelasKamar(s);
        return {
          id: s.id,
          nama_lengkap: s.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          kelas_kamar: kk.kelas_kamar,
        };
      });

      let logsForDate: DailyLogRow[] = [];
      if (allSantri.length > 0) {
        const santriIds = allSantri.map((s) => s.id);
        const { data: lRows, error: lErr } = await admin
          .from("daily_logs")
          .select(
            "id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags",
          )
          .eq("tanggal", tanggal)
          .in("santri_id", santriIds)
          .order("updated_at", { ascending: false });

        if (lErr) {
          return jsonResponse(req, { error: "Gagal memuat laporan harian." }, 500);
        }
        logsForDate = (lRows || []) as DailyLogRow[];
      }

      const santriMap = new Map(allSantri.map((s) => [s.id, s]));
      const logBySantri = new Map(logsForDate.map((l) => [l.santri_id, l]));

      const totalSantriAktif = allSantri.length;
      const sudahLaporCount = logsForDate.filter((l) => santriMap.has(l.santri_id)).length;
      const terlambatCount = logsForDate.filter((l) =>
        l.anomaly_flags.some((f) => f.startsWith("Terlambat Lapor")),
      ).length;
      const anomaliCount = logsForDate.filter((l) =>
        l.anomaly_flags.some((f) => f.startsWith("Perlu Dicek")),
      ).length;

      const kelasOptions = Array.from(new Set(allSantri.map((s) => s.kelas_kamar))).sort();

      let combined = allSantri.map((s) => {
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
            r.kelas_kamar.toLowerCase().includes(search),
        );
      }
      if (statusFilter === "sudah_lapor") {
        combined = combined.filter((r) => Boolean(r.log));
      } else if (statusFilter === "belum_lapor") {
        combined = combined.filter((r) => !r.log);
      } else if (statusFilter === "terlambat") {
        combined = combined.filter((r) =>
          r.log?.anomaly_flags.some((f) => f.startsWith("Terlambat Lapor")),
        );
      } else if (statusFilter === "anomali") {
        combined = combined.filter((r) =>
          r.log?.anomaly_flags.some((f) => f.startsWith("Perlu Dicek")),
        );
      } else if (statusFilter === "diedit") {
        combined = combined.filter((r) => (r.log?.edit_count || 0) > 0);
      }

      const totalFiltered = combined.length;
      const offset = (page - 1) * pageSize;
      const paginated = combined.slice(offset, offset + pageSize);

      return jsonResponse(req, {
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
    }

    const auditMatch = /^\/ustadzah\/logs\/([^/]+)\/audit$/.exec(route);
    if (method === "GET" && auditMatch) {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;

      const adminId = check.auth.id;
      const logId = decodeURIComponent(auditMatch[1]);

      const { data: logRow, error: logErr } = await admin
        .from("daily_logs")
        .select("id, santri_id")
        .eq("id", logId)
        .maybeSingle();

      if (logErr || !logRow) {
        return jsonResponse(req, { error: "Laporan tidak ditemukan." }, 404);
      }

      const { data: ownerRow } = await admin
        .from("santri_accounts")
        .select("id")
        .eq("id", logRow.santri_id)
        .eq("admin_id", adminId)
        .maybeSingle();

      if (!ownerRow) {
        return jsonResponse(
          req,
          { error: "Anda tidak memiliki akses ke log santri kamar lain." },
          403,
        );
      }

      const { data, error } = await admin
        .from("log_audit_history")
        .select("id, daily_log_id, field_changed, old_value, new_value, changed_at")
        .eq("daily_log_id", logId)
        .order("changed_at", { ascending: false });

      if (error) {
        return jsonResponse(req, { error: "Gagal memuat riwayat perubahan." }, 500);
      }
      return jsonResponse(req, { items: (data || []) as AuditHistoryItem[] });
    }

    // ------------------------------------------------------------------------
    // USTADZAH (ADMIN): SANTRI MANAGEMENT & CREDENTIAL / FULL LOGS
    // ------------------------------------------------------------------------
    if (method === "GET" && route === "/ustadzah/santri") {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;
      const adminId = check.auth.id;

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

      const primary = await admin
        .from("santri_accounts")
        .select(
          "id, admin_id, nama_lengkap, kelas, kamar, kelas_kamar, pin_encrypted, parent_pin_hash, is_active, last_login_at, created_at",
        )
        .eq("admin_id", adminId)
        .order("nama_lengkap", { ascending: true });

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await admin
          .from("santri_accounts")
          .select(
            "id, admin_id, nama_lengkap, kelas_kamar, parent_pin_hash, is_active, last_login_at, created_at",
          )
          .eq("admin_id", adminId)
          .order("nama_lengkap", { ascending: true });

        if (fallback.error) {
          return jsonResponse(
            req,
            {
              error: isMissingTableError(fallback.error)
                ? "Tabel database Supabase belum dibuat. Jalankan skrip SQL migrasi di SQL Editor Supabase."
                : "Gagal memuat daftar akun santri.",
            },
            500,
          );
        }
        rawRows = fallback.data || [];
      } else if (primary.error) {
        return jsonResponse(
          req,
          {
            error: isMissingTableError(primary.error)
              ? "Tabel database Supabase belum dibuat. Jalankan skrip SQL migrasi di SQL Editor Supabase."
              : "Gagal memuat daftar akun santri.",
          },
          500,
        );
      } else {
        rawRows = primary.data || [];
      }

      const items = rawRows.map((row) => {
        const kk = splitKelasKamar(row);
        const enc =
          row.pin_encrypted ||
          (row.parent_pin_hash?.startsWith("encv1:") ? row.parent_pin_hash : null);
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

      return jsonResponse(req, { items });
    }

    if (method === "POST" && route === "/ustadzah/santri") {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;
      const adminId = check.auth.id;

      const body = await readJsonBody(req);
      const clientUuid = normalizeUuid(body.uuid || body.id);
      const nama_lengkap = String(body.nama_lengkap || "").trim();
      const kelas = String(body.kelas || "").trim();
      const kamar = String(body.kamar || "").trim();
      const pin = String(body.pin || "").trim();

      if (!nama_lengkap || !kelas || !kamar || !/^\d{4,6}$/.test(pin)) {
        return jsonResponse(
          req,
          {
            error:
              "Nama lengkap, kelas, kamar, dan PIN login (4–6 digit) wajib diisi.",
          },
          400,
        );
      }

      const kelas_kamar = formatKelasKamar(kelas, kamar);
      const pin_hash = hashSecret(pin);
      const pin_encrypted = encryptCredentialPin(pin);
      const nowIso = new Date().toISOString();

      await ensureUstadzahProfile(admin, adminId, check.auth.nama, check.auth.email);

      // Idempotent retry check by uuid / id
      if (clientUuid) {
        const byUuid = await admin
          .from("santri_accounts")
          .select("id, admin_id, uuid, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at, updated_at")
          .eq("admin_id", adminId)
          .or(`id.eq.${clientUuid},uuid.eq.${clientUuid}`)
          .maybeSingle();

        if (!byUuid.error && byUuid.data) {
          const kk = splitKelasKamar(byUuid.data);
          return jsonResponse(req, {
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
        }
      }

      const { data: existingInRoom } = await admin
        .from("santri_accounts")
        .select("id")
        .eq("admin_id", adminId)
        .ilike("nama_lengkap", escapeIlikeLiteral(nama_lengkap))
        .ilike("kelas_kamar", escapeIlikeLiteral(kelas_kamar))
        .maybeSingle();

      if (existingInRoom) {
        return jsonResponse(
          req,
          {
            error:
              "Santri dengan nama, kelas, dan kamar tersebut sudah terdaftar.",
          },
          409,
        );
      }

      let insertedId = "";
      let createdAt = nowIso;
      let updatedAt = nowIso;

      const primary = await admin
        .from("santri_accounts")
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
        .select("id, created_at, updated_at")
        .single();

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await admin
          .from("santri_accounts")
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
          .select("id, created_at")
          .single();

        if (fallback.error || !fallback.data) {
          return jsonResponse(
            req,
            {
              error: isMissingTableError(fallback.error)
                ? "Tabel database Supabase belum dibuat. Jalankan skrip SQL migrasi di SQL Editor Supabase."
                : "Gagal membuat akun santri.",
            },
            500,
          );
        }
        insertedId = fallback.data.id;
        createdAt = fallback.data.created_at;
        updatedAt = createdAt;
      } else if (primary.error || !primary.data) {
        return jsonResponse(
          req,
          {
            error: isMissingTableError(primary.error)
              ? "Tabel database Supabase belum dibuat. Jalankan skrip SQL migrasi di SQL Editor Supabase."
              : "Gagal membuat akun santri.",
          },
          500,
        );
      } else {
        insertedId = primary.data.id;
        createdAt = primary.data.created_at;
        updatedAt = (primary.data.updated_at as string | undefined) || createdAt;
      }

      const santri = {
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

      return jsonResponse(req, {
        santri,
        credential: {
          id: insertedId,
          nama_lengkap,
          kelas,
          kamar,
          pin_awal: pin,
        },
      });
    }

    const credMatch = /^\/ustadzah\/santri\/([^/]+)\/credential$/.exec(route);
    if (method === "GET" && credMatch) {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;
      const adminId = check.auth.id;
      const id = decodeURIComponent(credMatch[1]);

      let row: {
        id: string;
        nama_lengkap: string;
        kelas?: string | null;
        kamar?: string | null;
        kelas_kamar: string;
        pin_encrypted?: string | null;
        parent_pin_hash?: string | null;
      } | null = null;

      const primary = await admin
        .from("santri_accounts")
        .select(
          "id, nama_lengkap, kelas, kamar, kelas_kamar, pin_encrypted, parent_pin_hash",
        )
        .eq("id", id)
        .eq("admin_id", adminId)
        .maybeSingle();

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await admin
          .from("santri_accounts")
          .select("id, nama_lengkap, kelas_kamar, parent_pin_hash")
          .eq("id", id)
          .eq("admin_id", adminId)
          .maybeSingle();
        row = fallback.data;
      } else {
        row = primary.data;
      }

      if (!row) {
        return jsonResponse(
          req,
          { error: "Santri tidak ditemukan di kamar Anda." },
          404,
        );
      }

      const enc =
        row.pin_encrypted ||
        (row.parent_pin_hash?.startsWith("encv1:") ? row.parent_pin_hash : null);
      const pin = decryptCredentialPin(enc);
      if (!pin) {
        return jsonResponse(
          req,
          {
            error:
              "PIN login untuk akun ini belum tersimpan atau kunci enkripsi berbeda. Daftarkan ulang akun ini bila perlu.",
          },
          404,
        );
      }

      const kk = splitKelasKamar(row);
      return jsonResponse(req, {
        credential: {
          id: row.id,
          nama_lengkap: row.nama_lengkap,
          kelas: kk.kelas,
          kamar: kk.kamar,
          pin_awal: pin,
        },
      });
    }

    const santriLogsMatch = /^\/ustadzah\/santri\/([^/]+)\/logs$/.exec(route);
    if (method === "GET" && santriLogsMatch) {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;
      const adminId = check.auth.id;
      const santriId = decodeURIComponent(santriLogsMatch[1]);
      const wib = getWibInfo();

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

      const primary = await admin
        .from("santri_accounts")
        .select(
          "id, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at",
        )
        .eq("id", santriId)
        .eq("admin_id", adminId)
        .maybeSingle();

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await admin
          .from("santri_accounts")
          .select(
            "id, nama_lengkap, kelas_kamar, is_active, last_login_at, created_at",
          )
          .eq("id", santriId)
          .eq("admin_id", adminId)
          .maybeSingle();
        if (fallback.error) {
          return jsonResponse(req, { error: "Gagal memuat data santri." }, 500);
        }
        row = fallback.data;
      } else if (primary.error) {
        return jsonResponse(req, { error: "Gagal memuat data santri." }, 500);
      } else {
        row = primary.data;
      }

      if (!row) {
        return jsonResponse(
          req,
          { error: "Santri tidak ditemukan di kamar Anda." },
          404,
        );
      }

      const { data: logsData, error: logsErr } = await admin
        .from("daily_logs")
        .select(
          "id, santri_id, tanggal, sholat_data, submitted_at, updated_at, edit_count, anomaly_flags",
        )
        .eq("santri_id", santriId)
        .order("tanggal", { ascending: false })
        .limit(365);

      if (logsErr) {
        return jsonResponse(
          req,
          { error: "Gagal memuat riwayat laporan sholat santri." },
          500,
        );
      }

      const kk = splitKelasKamar(row);
      return jsonResponse(req, {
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
      });
    }

    const toggleMatch = /^\/ustadzah\/santri\/([^/]+)\/toggle-active$/.exec(route);
    if (method === "PATCH" && toggleMatch) {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;
      const adminId = check.auth.id;
      const id = decodeURIComponent(toggleMatch[1]);
      const body = await readJsonBody(req);
      const isActive = Boolean(body.is_active);
      const nowIso = new Date().toISOString();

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

      const primary = await admin
        .from("santri_accounts")
        .update({ is_active: isActive, updated_at: nowIso })
        .eq("id", id)
        .eq("admin_id", adminId)
        .select("id, admin_id, uuid, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at, updated_at")
        .maybeSingle();

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await admin
          .from("santri_accounts")
          .update({ is_active: isActive })
          .eq("id", id)
          .eq("admin_id", adminId)
          .select("id, admin_id, nama_lengkap, kelas_kamar, is_active, last_login_at, created_at")
          .maybeSingle();
        row = fallback.data;
      } else {
        row = primary.data;
      }

      if (!row) {
        return jsonResponse(
          req,
          { error: "Santri tidak ditemukan di kamar Anda." },
          404,
        );
      }

      const kk = splitKelasKamar(row);
      return jsonResponse(req, {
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
    }

    const pinMatch = /^\/ustadzah\/santri\/([^/]+)\/pin$/.exec(route);
    if (method === "PATCH" && pinMatch) {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;
      const adminId = check.auth.id;
      const id = decodeURIComponent(pinMatch[1]);
      const body = await readJsonBody(req);
      const pin = String(body.pin || "").trim();

      if (!/^\d{4,6}$/.test(pin)) {
        return jsonResponse(
          req,
          { error: "PIN baru harus berupa angka 4–6 digit." },
          400,
        );
      }

      const pin_hash = hashSecret(pin);
      const pin_encrypted = encryptCredentialPin(pin);
      const nowIso = new Date().toISOString();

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

      const primary = await admin
        .from("santri_accounts")
        .update({
          pin_hash,
          pin_encrypted,
          parent_pin_hash: pin_encrypted,
          updated_at: nowIso,
        })
        .eq("id", id)
        .eq("admin_id", adminId)
        .select("id, admin_id, uuid, nama_lengkap, kelas, kamar, kelas_kamar, is_active, last_login_at, created_at, updated_at")
        .maybeSingle();

      if (primary.error && isMissingColumnError(primary.error)) {
        const fallback = await admin
          .from("santri_accounts")
          .update({
            pin_hash,
            parent_pin_hash: pin_encrypted,
          })
          .eq("id", id)
          .eq("admin_id", adminId)
          .select("id, admin_id, nama_lengkap, kelas_kamar, is_active, last_login_at, created_at")
          .maybeSingle();
        row = fallback.data;
      } else {
        row = primary.data;
      }

      if (!row) {
        return jsonResponse(
          req,
          { error: "Santri tidak ditemukan di kamar Anda." },
          404,
        );
      }

      const kk = splitKelasKamar(row);
      return jsonResponse(req, {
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
    }

    const deleteMatch = /^\/ustadzah\/santri\/([^/]+)$/.exec(route);
    if (method === "DELETE" && deleteMatch) {
      const check = await authenticateRequest(req, admin, "ustadzah");
      if (!check.ok) return check.response;
      const adminId = check.auth.id;
      const id = decodeURIComponent(deleteMatch[1]);

      const { data: targetSantri, error: findErr } = await admin
        .from("santri_accounts")
        .select("id")
        .eq("id", id)
        .eq("admin_id", adminId)
        .maybeSingle();

      if (findErr) {
        return jsonResponse(
          req,
          { error: "Gagal memverifikasi akun santri." },
          500,
        );
      }
      if (!targetSantri) {
        return jsonResponse(
          req,
          { error: "Santri tidak ditemukan di kamar Anda." },
          404,
        );
      }

      const { data: santriLogs, error: fetchLogsErr } = await admin
        .from("daily_logs")
        .select("id")
        .eq("santri_id", id);

      if (fetchLogsErr) {
        return jsonResponse(
          req,
          { error: "Gagal memeriksa riwayat laporan santri." },
          500,
        );
      }

      const logIds = (santriLogs || []).map((row) => String(row.id));
      for (let i = 0; i < logIds.length; i += 100) {
        const chunk = logIds.slice(i, i + 100);
        const { error: delAuditErr } = await admin
          .from("log_audit_history")
          .delete()
          .in("daily_log_id", chunk);

        if (delAuditErr) {
          return jsonResponse(
            req,
            { error: "Gagal menghapus riwayat edit laporan santri." },
            500,
          );
        }
      }

      const { error: delLogsErr } = await admin
        .from("daily_logs")
        .delete()
        .eq("santri_id", id);

      if (delLogsErr) {
        return jsonResponse(
          req,
          { error: "Gagal menghapus riwayat laporan sholat santri." },
          500,
        );
      }

      const { data, error } = await admin
        .from("santri_accounts")
        .delete()
        .eq("id", id)
        .eq("admin_id", adminId)
        .select("id")
        .maybeSingle();

      if (error) {
        return jsonResponse(req, { error: "Gagal menghapus akun santri." }, 500);
      }
      if (!data) {
        return jsonResponse(
          req,
          { error: "Santri tidak ditemukan di kamar Anda." },
          404,
        );
      }

      return jsonResponse(req, { ok: true, id: data.id });
    }

    return jsonResponse(req, { error: `Endpoint tidak ditemukan: ${method} ${route}` }, 404);
  } catch (err) {
    return jsonResponse(
      req,
      {
        error:
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan pada server Supabase Edge Function.",
      },
      500,
    );
  }
});
