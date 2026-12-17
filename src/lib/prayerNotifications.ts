import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { LocalNotificationSchema } from '@capacitor/local-notifications';
import {
  PRAYER_NOTIF_SLOTS,
  SHOLAT_LABEL_MAP,
  formatMinutesToHHMM,
} from '../types/ibadah';
import type {
  ComputedPrayerDay,
  HaidEndSlot,
  PrayerLocationConfig,
  PrayerNotifSlotKey,
  PrayerNotificationSoundMode,
  PrayerReminderPreferences,
  SholatKey,
} from '../types/ibadah';
import {
  CHRONO_SLOT_INDEX,
} from '../types/ibadah';
import {
  DEFAULT_PRAYER_LOCATION,
  computePrayerScheduleRange,
  formatTzLabel,
  getLocalClockForTzOffset,
} from './prayerTimes';

const PREFS_STORAGE_PREFIX = 'mutabaah_prayer_reminder_prefs_v1_';
const LAST_SCHEDULE_HASH_PREFIX = 'mutabaah_prayer_sched_hash_v1_';
const PRAYER_NOTIF_ID_BASE = 70000;
const SCHEDULE_DAYS_AHEAD = 7;

export const CHANNEL_ADZAN = 'mutabaah_adzan_v1';
export const CHANNEL_ADZAN_SUBUH = 'mutabaah_adzan_subuh_v1';
export const CHANNEL_DHUHA = 'mutabaah_dhuha_v1';
export const CHANNEL_SILENT = 'mutabaah_silent_v1';

const SLOT_OFFSET_INDEX: Record<PrayerNotifSlotKey, number> = {
  subuh: 1,
  dhuha: 2,
  dzuhur: 3,
  ashar: 4,
  maghrib: 5,
  isya: 6,
};

export function createDefaultPrayerReminderPreferences(
  role: 'santri' | 'ustadzah'
): PrayerReminderPreferences {
  return {
    // Santri: wajib aktif permanen; Admin: aktif secara default namun bebas dimatikan
    enabled: true,
    soundMode: 'adzan',
    slots: {
      subuh: true,
      dhuha: true,
      dzuhur: true,
      ashar: true,
      maghrib: true,
      isya: true,
    },
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeReminderPreferencesForRole(
  role: 'santri' | 'ustadzah',
  prefs: Partial<PrayerReminderPreferences> | null | undefined
): PrayerReminderPreferences {
  const base = createDefaultPrayerReminderPreferences(role);
  const rawSlots = prefs?.slots || ({} as Partial<Record<PrayerNotifSlotKey, boolean>>);

  if (role === 'santri') {
    // Aturan wajib santri: tidak bisa dinonaktifkan & tidak bisa disenyapkan
    const soundMode: PrayerNotificationSoundMode =
      prefs?.soundMode === 'chime' ? 'chime' : 'adzan';
    return {
      enabled: true,
      soundMode,
      slots: {
        subuh: true,
        dhuha: true,
        dzuhur: true,
        ashar: true,
        maghrib: true,
        isya: true,
      },
      updatedAt: prefs?.updatedAt || base.updatedAt,
    };
  }

  // Admin (Ustadzah): leluasa aktif/nonaktif, pilih suara, dan pilih waktu sholat
  const soundMode: PrayerNotificationSoundMode =
    prefs?.soundMode === 'adzan' ||
    prefs?.soundMode === 'chime' ||
    prefs?.soundMode === 'silent'
      ? prefs.soundMode
      : 'adzan';

  return {
    enabled: typeof prefs?.enabled === 'boolean' ? prefs.enabled : true,
    soundMode,
    slots: {
      subuh: typeof rawSlots.subuh === 'boolean' ? rawSlots.subuh : true,
      dhuha: typeof rawSlots.dhuha === 'boolean' ? rawSlots.dhuha : true,
      dzuhur: typeof rawSlots.dzuhur === 'boolean' ? rawSlots.dzuhur : true,
      ashar: typeof rawSlots.ashar === 'boolean' ? rawSlots.ashar : true,
      maghrib: typeof rawSlots.maghrib === 'boolean' ? rawSlots.maghrib : true,
      isya: typeof rawSlots.isya === 'boolean' ? rawSlots.isya : true,
    },
    updatedAt: prefs?.updatedAt || base.updatedAt,
  };
}

export function loadPrayerReminderPreferences(
  role: 'santri' | 'ustadzah',
  userId: string
): PrayerReminderPreferences {
  if (typeof window === 'undefined') {
    return createDefaultPrayerReminderPreferences(role);
  }
  try {
    const raw = window.localStorage.getItem(`${PREFS_STORAGE_PREFIX}${role}_${userId}`);
    if (!raw) return createDefaultPrayerReminderPreferences(role);
    return normalizeReminderPreferencesForRole(role, JSON.parse(raw));
  } catch {
    return createDefaultPrayerReminderPreferences(role);
  }
}

export function savePrayerReminderPreferences(
  role: 'santri' | 'ustadzah',
  userId: string,
  prefs: PrayerReminderPreferences
): PrayerReminderPreferences {
  const normalized = normalizeReminderPreferencesForRole(role, {
    ...prefs,
    updatedAt: new Date().toISOString(),
  });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        `${PREFS_STORAGE_PREFIX}${role}_${userId}`,
        JSON.stringify(normalized)
      );
    } catch {
      // Ignore storage errors
    }
  }
  return normalized;
}

// ============================================================================
// AUDIO PLAYBACK & PREVIEW (ADZAN / SUBUH / DHUHA)
// ============================================================================
let activeAudioElement: HTMLAudioElement | null = null;
let audioPlayingListeners = new Set<(playingKind: 'adzan' | 'subuh' | 'chime' | null) => void>();
let currentPlayingKind: 'adzan' | 'subuh' | 'chime' | null = null;

function setPlayingKind(kind: 'adzan' | 'subuh' | 'chime' | null) {
  currentPlayingKind = kind;
  for (const fn of audioPlayingListeners) {
    try {
      fn(kind);
    } catch {
      // Ignore listener error
    }
  }
}

export function subscribeAudioPreviewState(
  listener: (playingKind: 'adzan' | 'subuh' | 'chime' | null) => void
): () => void {
  audioPlayingListeners.add(listener);
  listener(currentPlayingKind);
  return () => {
    audioPlayingListeners.delete(listener);
  };
}

export function stopAdzanAudio(): void {
  if (activeAudioElement) {
    try {
      activeAudioElement.pause();
      activeAudioElement.currentTime = 0;
    } catch {
      // Ignore audio stop errors
    }
    activeAudioElement = null;
  }
  setPlayingKind(null);
}

export async function playAdzanAudio(
  kind: 'adzan' | 'subuh' | 'chime' = 'adzan'
): Promise<boolean> {
  stopAdzanAudio();
  if (typeof window === 'undefined') return false;

  const src =
    kind === 'subuh'
      ? '/audio/adzan_subuh.wav'
      : kind === 'chime'
        ? '/audio/dhuha_reminder.wav'
        : '/audio/adzan_reminder.wav';

  try {
    const audio = new Audio(src);
    audio.volume = 1.0;
    activeAudioElement = audio;
    setPlayingKind(kind);

    audio.addEventListener('ended', () => {
      if (activeAudioElement === audio) {
        activeAudioElement = null;
        setPlayingKind(null);
      }
    });
    audio.addEventListener('error', () => {
      if (activeAudioElement === audio) {
        activeAudioElement = null;
        setPlayingKind(null);
      }
    });

    await audio.play();
    return true;
  } catch {
    activeAudioElement = null;
    setPlayingKind(null);
    return false;
  }
}

// ============================================================================
// PERMISSION MANAGEMENT (ANDROID CAPACITOR + WEB NOTIFICATION API)
// ============================================================================
export type NotificationPermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export async function checkNotificationPermission(): Promise<NotificationPermissionState> {
  try {
    if (Capacitor.isNativePlatform()) {
      const res = await LocalNotifications.checkPermissions();
      if (res.display === 'granted') return 'granted';
      if (res.display === 'denied') return 'denied';
      return 'prompt';
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'unsupported';
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  try {
    if (Capacitor.isNativePlatform()) {
      const res = await LocalNotifications.requestPermissions();
      if (res.display === 'granted') return 'granted';
      if (res.display === 'denied') return 'denied';
      return 'prompt';
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') return 'granted';
    if (perm === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'unsupported';
  }
}

// ============================================================================
// NATIVE ANDROID CHANNELS & SCHEDULER + WEB FOREGROUND TIMERS
// ============================================================================
let channelsInitialized = false;
let webTimers: number[] = [];

async function ensureAndroidNotificationChannels(): Promise<void> {
  if (channelsInitialized || !Capacitor.isNativePlatform()) return;
  if (Capacitor.getPlatform() !== 'android') {
    channelsInitialized = true;
    return;
  }
  try {
    await Promise.all([
      LocalNotifications.createChannel({
        id: CHANNEL_ADZAN,
        name: 'Adzan Waktu Sholat',
        description: 'Pengingat masuk waktu sholat fardhu (Dzuhur, Ashar, Maghrib, Isya)',
        importance: 5,
        visibility: 1,
        vibration: true,
        sound: 'adzan_reminder.wav',
      }),
      LocalNotifications.createChannel({
        id: CHANNEL_ADZAN_SUBUH,
        name: 'Adzan Sholat Subuh',
        description: 'Pengingat masuk waktu sholat Subuh',
        importance: 5,
        visibility: 1,
        vibration: true,
        sound: 'adzan_subuh.wav',
      }),
      LocalNotifications.createChannel({
        id: CHANNEL_DHUHA,
        name: 'Pengingat Sholat Dhuha',
        description: 'Notifikasi ringan masuk waktu sholat Dhuha (07:00)',
        importance: 4,
        visibility: 1,
        vibration: true,
        sound: 'dhuha_reminder.wav',
      }),
      LocalNotifications.createChannel({
        id: CHANNEL_SILENT,
        name: 'Notifikasi Sholat Senyap',
        description: 'Notifikasi masuk waktu sholat tanpa suara (khusus Admin)',
        importance: 3,
        visibility: 1,
        vibration: false,
      }),
    ]);
    channelsInitialized = true;
  } catch {
    // Ignore channel creation failures on older devices
  }
}

function getAllManagedNotificationIds(): number[] {
  const ids: number[] = [];
  for (let d = 0; d < SCHEDULE_DAYS_AHEAD + 2; d++) {
    for (const slot of PRAYER_NOTIF_SLOTS) {
      ids.push(PRAYER_NOTIF_ID_BASE + d * 10 + SLOT_OFFSET_INDEX[slot]);
    }
  }
  return ids;
}

export function clearWebPrayerTimers(): void {
  for (const t of webTimers) {
    window.clearTimeout(t);
  }
  webTimers = [];
}

export async function cancelAllPrayerNotifications(
  role?: 'santri' | 'ustadzah',
  userId?: string
): Promise<void> {
  clearWebPrayerTimers();
  stopAdzanAudio();

  if (role && userId && typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(`${LAST_SCHEDULE_HASH_PREFIX}${role}_${userId}`);
    } catch {
      // Ignore storage error
    }
  }

  if (Capacitor.isNativePlatform()) {
    try {
      const pending = await LocalNotifications.getPending();
      const managedIds = new Set(getAllManagedNotificationIds());
      const toCancel = pending.notifications
        .filter((n) => managedIds.has(n.id))
        .map((n) => ({ id: n.id }));
      if (toCancel.length > 0) {
        await LocalNotifications.cancel({ notifications: toCancel });
      }
    } catch {
      // Ignore native cancel errors
    }
  }
}

function getSlotStartMinutesFromDay(day: ComputedPrayerDay, slot: PrayerNotifSlotKey): number {
  switch (slot) {
    case 'subuh':
      return day.subuh;
    case 'dhuha':
      return day.dhuhaStart;
    case 'dzuhur':
      return day.dzuhur;
    case 'ashar':
      return day.ashar;
    case 'maghrib':
      return day.maghrib;
    case 'isya':
      return day.isya;
  }
}

function buildLocalDateForPrayer(
  tanggal: string,
  minutesFromMidnight: number,
  tzOffsetHours: number
): Date {
  const [y, m, d] = tanggal.split('-').map(Number);
  const hh = Math.floor(minutesFromMidnight / 60);
  const mm = minutesFromMidnight % 60;
  // Convert local location wall-clock (y,m,d,hh,mm at tzOffsetHours) into exact UTC timestamp
  const utcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0) - tzOffsetHours * 3_600_000;
  return new Date(utcMs);
}

function buildNotificationCopy(
  slot: PrayerNotifSlotKey,
  timeMin: number,
  location: PrayerLocationConfig
): { title: string; body: string } {
  const hhmm = formatMinutesToHHMM(timeMin);
  const tzLabel = formatTzLabel(location.tz_offset_hours);
  if (slot === 'dhuha') {
    return {
      title: `Waktu Sholat Dhuha (${hhmm} ${tzLabel})`,
      body: `Laporan Dhuha dibuka 07:00 – 11:00 ${tzLabel} · ${location.city_name}`,
    };
  }
  const label = SHOLAT_LABEL_MAP[slot];
  return {
    title: `Waktu Sholat ${label} Telah Masuk (${hhmm} ${tzLabel})`,
    body: `Wilayah ${location.city_name} · Segera tunaikan sholat & catat laporan Mutabaah.`,
  };
}

export interface SyncPrayerNotificationInput {
  role: 'santri' | 'ustadzah';
  userId: string;
  location: PrayerLocationConfig | null;
  preferences: PrayerReminderPreferences;
  isHaidActive: boolean;
  /** If Santri became Suci today at a specific slot, skip earlier slots today */
  suciTodayFromSlot?: HaidEndSlot | null;
  serverNowMs?: number;
  forceReschedule?: boolean;
}

export interface SyncPrayerNotificationResult {
  status: 'scheduled' | 'paused_haid' | 'disabled_admin' | 'permission_needed' | 'skipped_unchanged';
  scheduledCount: number;
  nextTriggerAt: string | null;
}

export async function syncPrayerNotifications(
  input: SyncPrayerNotificationInput
): Promise<SyncPrayerNotificationResult> {
  const { role, userId, isHaidActive, suciTodayFromSlot, forceReschedule } = input;
  const prefs = normalizeReminderPreferencesForRole(role, input.preferences);
  const loc = input.location || DEFAULT_PRAYER_LOCATION;
  const nowMs = input.serverNowMs || Date.now();

  // 1. Pengecualian Udzur Haid (khusus Santri): otomatis matikan semua notifikasi & suara
  if (role === 'santri' && isHaidActive) {
    await cancelAllPrayerNotifications(role, userId);
    return { status: 'paused_haid', scheduledCount: 0, nextTriggerAt: null };
  }

  // 2. Akun Admin bebas menonaktifkan pengingat
  if (role === 'ustadzah' && !prefs.enabled) {
    await cancelAllPrayerNotifications(role, userId);
    return { status: 'disabled_admin', scheduledCount: 0, nextTriggerAt: null };
  }

  const localClock = getLocalClockForTzOffset(loc.tz_offset_hours, nowMs);
  const scheduleHash = JSON.stringify({
    v: 1,
    role,
    today: localClock.tanggal,
    lat: loc.latitude,
    lng: loc.longitude,
    tz: loc.tz_offset_hours,
    off: loc.minute_offset,
    city: loc.city_name,
    sound: prefs.soundMode,
    slots: prefs.slots,
    suci: suciTodayFromSlot || '',
  });

  const hashKey = `${LAST_SCHEDULE_HASH_PREFIX}${role}_${userId}`;
  const isNative = Capacitor.isNativePlatform();

  // On native, avoid churning Android AlarmManager if hash is identical for today
  if (isNative && !forceReschedule && typeof window !== 'undefined') {
    const prevHash = window.localStorage.getItem(hashKey);
    if (prevHash === scheduleHash) {
      return { status: 'skipped_unchanged', scheduledCount: 0, nextTriggerAt: null };
    }
  }

  const days = computePrayerScheduleRange(localClock.tanggal, SCHEDULE_DAYS_AHEAD, loc);

  interface PlannedTrigger {
    id: number;
    dayIndex: number;
    slot: PrayerNotifSlotKey;
    fireAt: Date;
    title: string;
    body: string;
    channelId: string;
    soundFile: string | undefined;
    audioKind: 'adzan' | 'subuh' | 'chime' | null;
  }

  const triggers: PlannedTrigger[] = [];

  for (let dayIdx = 0; dayIdx < days.length; dayIdx++) {
    const day = days[dayIdx];
    for (const slot of PRAYER_NOTIF_SLOTS) {
      // Tahajud tidak ada dalam PRAYER_NOTIF_SLOTS (otomatis selalu dikecualikan)
      if (!prefs.slots[slot]) continue;

      // Jika santri baru suci hari ini mulai slot tertentu, jangan bunyikan slot sebelum end_slot
      if (dayIdx === 0 && suciTodayFromSlot) {
        if (suciTodayFromSlot === 'after_all') continue;
        const slotChrono = CHRONO_SLOT_INDEX[slot as SholatKey];
        const endChrono = CHRONO_SLOT_INDEX[suciTodayFromSlot as SholatKey];
        if (slotChrono < endChrono) continue;
      }

      const startMin = getSlotStartMinutesFromDay(day, slot);
      const fireAt = buildLocalDateForPrayer(day.tanggal, startMin, loc.tz_offset_hours);

      // Hanya jadwalkan waktu yang masih di masa depan (> 5 detik dari sekarang)
      if (fireAt.getTime() <= nowMs + 5000) continue;

      const copy = buildNotificationCopy(slot, startMin, loc);
      let channelId = CHANNEL_ADZAN;
      let soundFile: string | undefined = 'adzan_reminder.wav';
      let audioKind: 'adzan' | 'subuh' | 'chime' | null = 'adzan';

      if (prefs.soundMode === 'silent' && role === 'ustadzah') {
        channelId = CHANNEL_SILENT;
        soundFile = undefined;
        audioKind = null;
      } else if (slot === 'dhuha' || prefs.soundMode === 'chime') {
        channelId = CHANNEL_DHUHA;
        soundFile = 'dhuha_reminder.wav';
        audioKind = 'chime';
      } else if (slot === 'subuh') {
        channelId = CHANNEL_ADZAN_SUBUH;
        soundFile = 'adzan_subuh.wav';
        audioKind = 'subuh';
      }

      triggers.push({
        id: PRAYER_NOTIF_ID_BASE + dayIdx * 10 + SLOT_OFFSET_INDEX[slot],
        dayIndex: dayIdx,
        slot,
        fireAt,
        title: copy.title,
        body: copy.body,
        channelId,
        soundFile,
        audioKind,
      });
    }
  }

  triggers.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());

  // NATIVE ANDROID / IOS CAPACITOR SCHEDULING
  if (isNative) {
    const perm = await checkNotificationPermission();
    if (perm !== 'granted') {
      return { status: 'permission_needed', scheduledCount: 0, nextTriggerAt: null };
    }

    await ensureAndroidNotificationChannels();
    await cancelAllPrayerNotifications(role, userId);

    if (triggers.length > 0) {
      const notifications: LocalNotificationSchema[] = triggers.map((t) => ({
        id: t.id,
        title: t.title,
        body: t.body,
        channelId: t.channelId,
        sound: t.soundFile,
        schedule: {
          at: t.fireAt,
          allowWhileIdle: true,
        },
        extra: {
          type: 'prayer_reminder',
          slot: t.slot,
        },
      }));

      try {
        await LocalNotifications.schedule({ notifications });
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(hashKey, scheduleHash);
        }
      } catch {
        // Fallback silently if alarm permission restricted on specific OEM
      }
    }

    return {
      status: 'scheduled',
      scheduledCount: triggers.length,
      nextTriggerAt: triggers[0]?.fireAt.toISOString() || null,
    };
  }

  // WEB / PWA FOREGROUND SCHEDULER (aktif saat aplikasi/tab terbuka)
  clearWebPrayerTimers();
  const webTriggersToday = triggers.filter(
    (t) => t.fireAt.getTime() - nowMs <= 24 * 3_600_000
  );

  for (const t of webTriggersToday) {
    const delayMs = t.fireAt.getTime() - Date.now();
    if (delayMs <= 1000 || delayMs > 24 * 3_600_000) continue;

    const timerId = window.setTimeout(() => {
      // Mainkan suara Adzan / pengingat ringan jika bukan mode senyap
      if (t.audioKind) {
        void playAdzanAudio(t.audioKind);
      }
      // Tampilkan notifikasi browser jika izin sudah diberikan
      if ('Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(t.title, {
            body: t.body,
            tag: `mutabaah-prayer-${t.slot}`,
          });
        } catch {
          // Ignore browser notification error
        }
      }
    }, delayMs);

    webTimers.push(timerId);
  }

  return {
    status: 'scheduled',
    scheduledCount: webTriggersToday.length,
    nextTriggerAt: webTriggersToday[0]?.fireAt.toISOString() || null,
  };
}

let actionListenerRegistered = false;
const tapHandlers = new Set<(slot?: string) => void>();

export function subscribeNotificationTap(handler: (slot?: string) => void): () => void {
  tapHandlers.add(handler);
  if (Capacitor.isNativePlatform() && !actionListenerRegistered) {
    actionListenerRegistered = true;
    void LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
      const slot = (event.notification?.extra as { slot?: string } | undefined)?.slot;
      for (const fn of tapHandlers) {
        try {
          fn(slot);
        } catch {
          // Ignore handler error
        }
      }
    });
  }
  return () => {
    tapHandlers.delete(handler);
  };
}
