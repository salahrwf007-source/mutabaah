import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  SHOLAT_LIST,
  getMissedPunishedSlots,
  getSlotWindowState,
  getWibDateFromMs,
  getWibMinutesFromMs,
} from '../types/ibadah';
import type { DailyLogRow, HaidPeriodRow, SholatWindowsMap } from '../types/ibadah';
import { formatWibDate } from './api';
import type { CreatedCredential } from './api';

function slugifyFilename(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'santri';
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export interface PngDownloadResult {
  ok: boolean;
  filename: string;
  dataUrl?: string;
  blobUrl?: string;
  blob?: Blob;
  error?: string;
}

export interface PngDeliveryOutcome {
  ok: boolean;
  filename: string;
  dataUrl?: string;
  blobUrl?: string;
  blob?: Blob;
  isNative: boolean;
  isEmbeddedFrame: boolean;
  nativeSavedOrShared: boolean;
  cancelled?: boolean;
  error?: string;
}

export function isNativeCapacitorApp(): boolean {
  return typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform();
}

export function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(0, commaIdx);
    const base64 = dataUrl.slice(commaIdx + 1);
    const mimeMatch = /data:([^;]+)/.exec(header);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

function triggerCanvasPngDownload(
  canvas: HTMLCanvasElement,
  filename: string
): PngDownloadResult {
  try {
    const dataUrl = canvas.toDataURL('image/png');
    if (!dataUrl || dataUrl === 'data:,') {
      return {
        ok: false,
        filename,
        error: 'Gagal membuat gambar PNG di perangkat ini.',
      };
    }

    const blob = dataUrlToBlob(dataUrl);
    const blobUrl = blob ? URL.createObjectURL(blob) : undefined;

    if (!isNativeCapacitorApp()) {
      const href = blobUrl || dataUrl;
      const link = document.createElement('a');
      link.href = href;
      link.download = filename;
      link.setAttribute('download', filename);
      link.rel = 'noopener';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();

      setTimeout(() => {
        if (link.parentNode) {
          link.parentNode.removeChild(link);
        }
      }, 1000);
    }

    return {
      ok: true,
      filename,
      dataUrl,
      blobUrl,
      blob: blob || undefined,
    };
  } catch (err) {
    return {
      ok: false,
      filename,
      error: err instanceof Error ? err.message : 'Gagal mengekspor kartu PNG.',
    };
  }
}

export async function deliverPngExport(
  result: PngDownloadResult,
  shareTitle: string
): Promise<PngDeliveryOutcome> {
  const isNative = isNativeCapacitorApp();
  const embedded = isEmbeddedIframe();

  if (!result.ok || !result.dataUrl) {
    return {
      ok: false,
      filename: result.filename,
      isNative,
      isEmbeddedFrame: embedded,
      nativeSavedOrShared: false,
      error: result.error || 'Gagal membuat gambar PNG.',
    };
  }

  if (isNative) {
    const base64Data = result.dataUrl.split(',')[1] || '';
    if (!base64Data) {
      return {
        ok: false,
        filename: result.filename,
        dataUrl: result.dataUrl,
        blobUrl: result.blobUrl,
        blob: result.blob,
        isNative,
        isEmbeddedFrame: embedded,
        nativeSavedOrShared: false,
        error: 'Data gambar PNG kosong.',
      };
    }

    try {
      const writeRes = await Filesystem.writeFile({
        path: result.filename,
        data: base64Data,
        directory: Directory.Cache,
      });

      // Best-effort persistent copy in Documents/Mutabaah (ignored if restricted on older Android)
      try {
        await Filesystem.writeFile({
          path: `Mutabaah/${result.filename}`,
          data: base64Data,
          directory: Directory.Documents,
          recursive: true,
        });
      } catch {
        // Ignore optional Documents write failure; Cache + Share still works on all Android versions
      }

      await Share.share({
        title: shareTitle,
        dialogTitle: `Simpan / Bagikan ${shareTitle}`,
        files: [writeRes.uri],
      });

      return {
        ok: true,
        filename: result.filename,
        dataUrl: result.dataUrl,
        blobUrl: result.blobUrl,
        blob: result.blob,
        isNative,
        isEmbeddedFrame: embedded,
        nativeSavedOrShared: true,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      const isCancel = /cancel|abort|dismiss/i.test(msg);
      return {
        ok: true,
        filename: result.filename,
        dataUrl: result.dataUrl,
        blobUrl: result.blobUrl,
        blob: result.blob,
        isNative,
        isEmbeddedFrame: embedded,
        nativeSavedOrShared: false,
        cancelled: isCancel,
        error: isCancel ? undefined : msg || 'Gagal membuka menu simpan/bagikan Android.',
      };
    }
  }

  return {
    ok: true,
    filename: result.filename,
    dataUrl: result.dataUrl,
    blobUrl: result.blobUrl,
    blob: result.blob,
    isNative,
    isEmbeddedFrame: embedded,
    nativeSavedOrShared: false,
  };
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  const safeText = String(text ?? '');
  if (ctx.measureText(safeText).width <= maxWidth) return safeText;
  let cut = safeText;
  while (cut.length > 1 && ctx.measureText(`${cut}...`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
}

export function downloadCredentialCardPng(cred: CreatedCredential): PngDownloadResult {
  const filename = `kartu-login-${slugifyFilename(cred.nama_lengkap)}.png`;
  const width = 760;
  const height = 460;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { ok: false, filename, error: 'Canvas tidak didukung oleh browser ini.' };
  }
  ctx.scale(scale, scale);

  // Outer neutral frame
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Card body
  const pad = 28;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;
  drawRoundedRect(ctx, pad, pad, cardW, cardH, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  // Top emerald accent header
  ctx.save();
  drawRoundedRect(ctx, pad, pad, cardW, cardH, 24);
  ctx.clip();
  ctx.fillStyle = '#059669';
  ctx.fillRect(pad, pad, cardW, 92);
  ctx.restore();

  // Header typography
  ctx.fillStyle = '#D1FAE5';
  ctx.font = '600 13px system-ui, -apple-system, sans-serif';
  ctx.fillText('MUTABAAH HARIAN SANTRI', pad + 32, pad + 38);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText('Kartu Login Akun Santri', pad + 32, pad + 70);

  // Nama Lengkap
  const bodyTop = pad + 128;
  ctx.fillStyle = '#64748B';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  ctx.fillText('NAMA LENGKAP', pad + 32, bodyTop);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(truncateCanvasText(ctx, cred.nama_lengkap, cardW - 64), pad + 32, bodyTop + 32);

  // Divider
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(pad + 32, bodyTop + 52, cardW - 64, 1);

  // Kelas & Kamar side-by-side
  const colY = bodyTop + 82;
  const col2X = pad + 32 + (cardW - 64) / 2;

  ctx.fillStyle = '#64748B';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  ctx.fillText('KELAS', pad + 32, colY);
  ctx.fillText('KAMAR', col2X, colY);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 20px system-ui, -apple-system, sans-serif';
  ctx.fillText(truncateCanvasText(ctx, cred.kelas || '-', (cardW - 96) / 2), pad + 32, colY + 28);
  ctx.fillText(truncateCanvasText(ctx, cred.kamar || '-', (cardW - 96) / 2), col2X, colY + 28);

  // PIN Box
  const pinBoxY = colY + 54;
  drawRoundedRect(ctx, pad + 32, pinBoxY, cardW - 64, 78, 16);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#A7F3D0';
  ctx.stroke();

  ctx.fillStyle = '#047857';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  ctx.fillText('PIN LOGIN SANTRI', pad + 54, pinBoxY + 30);

  ctx.fillStyle = '#064E3B';
  ctx.font = '700 32px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(cred.pin_awal, pad + 54, pinBoxY + 62);

  ctx.fillStyle = '#475569';
  ctx.font = '500 12px system-ui, -apple-system, sans-serif';
  ctx.fillText('Masuk dengan Nama Lengkap & PIN ini', pad + 260, pinBoxY + 46);

  return triggerCanvasPngDownload(canvas, filename);
}

export interface SantriFullReportPngInput {
  santri: {
    nama_lengkap: string;
    kelas: string;
    kamar: string;
    kelas_kamar: string;
  };
  printedAtLabel: string;
  focusDate: string;
  focusedLog?: DailyLogRow | null;
  sholatWindows?: SholatWindowsMap | null;
  todayWib?: string;
  currentWibMinutes?: number;
  haidPeriods?: HaidPeriodRow[] | null;
}

export function downloadSantriFullReportCardPng({
  santri,
  printedAtLabel,
  focusDate,
  focusedLog,
  sholatWindows,
  todayWib,
  currentWibMinutes,
  haidPeriods,
}: SantriFullReportPngInput): PngDownloadResult {
  const nowMs = Date.now();
  const resolvedTodayWib = todayWib || getWibDateFromMs(nowMs);
  const resolvedWibMinutes =
    typeof currentWibMinutes === 'number' ? currentWibMinutes : getWibMinutesFromMs(nowMs);
  const activeDate = focusDate || focusedLog?.tanggal || resolvedTodayWib;
  const filename = `laporan-sholat-${slugifyFilename(santri.nama_lengkap)}-${activeDate || 'harian'}.png`;

  const entries = focusedLog ? Object.values(focusedLog.sholat_data || {}) : [];
  const filledCount = entries.length;
  const jamaahCount = entries.filter((e) => e?.status === 'Jamaah').length;
  const munfaridCount = entries.filter((e) => e?.status === 'Munfarid').length;
  const lateCount = entries.filter((e) => e?.is_late_report).length;
  const haidCount = SHOLAT_LIST.filter(
    (slot) =>
      getSlotWindowState({
        slotKey: slot.key,
        tanggal: activeDate,
        todayWib: resolvedTodayWib,
        currentWibMinutes: resolvedWibMinutes,
        windows: sholatWindows,
        entry: focusedLog?.sholat_data?.[slot.key] || null,
        haidPeriods,
      }) === 'haid'
  ).length;
  const missedCount = getMissedPunishedSlots({
    tanggal: activeDate,
    todayWib: resolvedTodayWib,
    currentWibMinutes: resolvedWibMinutes,
    windows: sholatWindows,
    sholatData: focusedLog?.sholat_data,
    haidPeriods,
  }).length;

  const width = 680;
  const pad = 20;
  const cardW = width - pad * 2; // 640
  const innerX = pad + 24; // 44
  const innerW = cardW - 48; // 592

  const headerH = 92;
  const summaryH = 40;
  const tableHeaderH = 38;
  const rowH = 44;
  const tableBodyH = SHOLAT_LIST.length * rowH; // 308
  const footerH = 34;

  const height =
    pad * 2 + headerH + 16 + summaryH + 10 + tableHeaderH + tableBodyH + 14 + footerH;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { ok: false, filename, error: 'Canvas tidak didukung oleh perangkat ini.' };
  }
  ctx.scale(scale, scale);

  // Outer backdrop
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Card body
  const cardH = height - pad * 2;
  drawRoundedRect(ctx, pad, pad, cardW, cardH, 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  // Emerald header strip
  ctx.save();
  drawRoundedRect(ctx, pad, pad, cardW, cardH, 20);
  ctx.clip();
  ctx.fillStyle = '#059669';
  ctx.fillRect(pad, pad, cardW, headerH);
  ctx.restore();

  ctx.fillStyle = '#D1FAE5';
  ctx.font = '600 11.5px system-ui, -apple-system, sans-serif';
  ctx.fillText('LAPORAN SHOLAT HARIAN', innerX, pad + 30);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(truncateCanvasText(ctx, santri.nama_lengkap, innerW), innerX, pad + 58);

  const kelasText =
    santri.kelas || santri.kamar
      ? `${santri.kelas ? `Kelas ${santri.kelas}` : ''}${
          santri.kelas && santri.kamar ? ' · ' : ''
        }${santri.kamar ? `Kamar ${santri.kamar}` : ''}`
      : santri.kelas_kamar;
  const dateLabel = activeDate ? formatWibDate(activeDate) : '-';
  ctx.fillStyle = '#ECFDF5';
  ctx.font = '500 12px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    truncateCanvasText(ctx, `${kelasText} · ${dateLabel}`, innerW),
    innerX,
    pad + 78
  );

  // Compact daily summary strip
  let y = pad + headerH + 16;
  drawRoundedRect(ctx, innerX, y, innerW, summaryH, 10);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 12.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    focusedLog
      ? `${filledCount} / ${SHOLAT_LIST.length} Waktu Sholat`
      : haidCount > 0
        ? `${haidCount} / ${SHOLAT_LIST.length} Udzur Haid`
        : missedCount > 0
          ? `${missedCount} Tidak Melapor`
          : 'Belum Ada Laporan',
    innerX + 14,
    y + 24
  );

  const summaryRight = focusedLog
    ? `${jamaahCount} Jamaah · ${munfaridCount} Munfarid${
        haidCount > 0 ? ` · ${haidCount} Haid` : ''
      }${
        missedCount > 0
          ? ` · ${missedCount} Tidak Melapor`
          : lateCount > 0
            ? ` · ${lateCount} Telat`
            : ''
      }`
    : haidCount > 0
      ? missedCount > 0
        ? `${haidCount} Udzur Haid · ${missedCount} Tdk Melapor`
        : 'Udzur Haid (Tidak Dihitung Bolos)'
      : missedCount > 0
        ? `${missedCount} Waktu Tidak Melapor`
        : '0 / 7 Melapor';
  ctx.fillStyle =
    missedCount > 0
      ? '#DC2626'
      : haidCount > 0 && !focusedLog
        ? '#BE123C'
        : focusedLog
          ? lateCount > 0
            ? '#B45309'
            : '#047857'
          : '#64748B';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  const srW = ctx.measureText(summaryRight).width;
  ctx.fillText(summaryRight, innerX + innerW - 14 - srW, y + 24);

  // 7-Sholat Table
  y += summaryH + 10;
  drawRoundedRect(ctx, innerX, y, innerW, tableHeaderH + tableBodyH, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  // Table header background
  ctx.save();
  drawRoundedRect(ctx, innerX, y, innerW, tableHeaderH + tableBodyH, 12);
  ctx.clip();
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(innerX, y, innerW, tableHeaderH);
  ctx.restore();

  const colPelaksanaanX = innerX + 210;
  const colStatusRightX = innerX + innerW - 18;

  ctx.fillStyle = '#475569';
  ctx.font = '700 11.5px system-ui, -apple-system, sans-serif';
  ctx.fillText('Waktu Sholat', innerX + 18, y + 23);
  ctx.fillText('Pelaksanaan', colPelaksanaanX, y + 23);
  const hdrKet = 'Ketepatan';
  const hdrKetW = ctx.measureText(hdrKet).width;
  ctx.fillText(hdrKet, colStatusRightX - hdrKetW, y + 23);

  SHOLAT_LIST.forEach((slot, idx) => {
    const ry = y + tableHeaderH + idx * rowH;

    // Row divider
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(innerX, ry, innerW, 1);

    // Subtle zebra striping
    if (idx % 2 === 1) {
      ctx.save();
      drawRoundedRect(ctx, innerX, y, innerW, tableHeaderH + tableBodyH, 12);
      ctx.clip();
      ctx.fillStyle = '#FAFBFD';
      ctx.fillRect(innerX, ry + 1, innerW, rowH - 1);
      ctx.restore();
    }

    const entry = focusedLog?.sholat_data?.[slot.key];

    // Column 1: Prayer Name
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 13.5px system-ui, -apple-system, sans-serif';
    ctx.fillText(slot.label, innerX + 18, ry + 27);

    // Column 2: Jamaah / Munfarid / -
    if (entry) {
      const isJamaah = entry.status === 'Jamaah';
      const pelText = isJamaah ? 'Jamaah' : 'Munfarid';
      const pillW = isJamaah ? 76 : 86;
      const pillH = 26;
      const pillY = ry + (rowH - pillH) / 2;

      drawRoundedRect(ctx, colPelaksanaanX, pillY, pillW, pillH, 8);
      ctx.fillStyle = isJamaah ? '#ECFDF5' : '#F1F5F9';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = isJamaah ? '#A7F3D0' : '#CBD5E1';
      ctx.stroke();

      ctx.fillStyle = isJamaah ? '#047857' : '#334155';
      ctx.font = '700 11.5px system-ui, -apple-system, sans-serif';
      const pelW = ctx.measureText(pelText).width;
      ctx.fillText(pelText, colPelaksanaanX + (pillW - pelW) / 2, ry + 26);

      // Column 3: Tepat Waktu / Telat
      const ketText = entry.is_late_report ? 'Telat' : 'Tepat Waktu';
      ctx.fillStyle = entry.is_late_report ? '#B45309' : '#059669';
      ctx.font = '700 12.5px system-ui, -apple-system, sans-serif';
      const ketW = ctx.measureText(ketText).width;
      ctx.fillText(ketText, colStatusRightX - ketW, ry + 27);
    } else {
      const slotState = getSlotWindowState({
        slotKey: slot.key,
        tanggal: activeDate,
        todayWib: resolvedTodayWib,
        currentWibMinutes: resolvedWibMinutes,
        windows: sholatWindows,
        entry: null,
        haidPeriods,
      });

      if (slotState === 'haid') {
        const pelText = 'Udzur Haid';
        const pillW = 92;
        const pillH = 26;
        const pillY = ry + (rowH - pillH) / 2;

        drawRoundedRect(ctx, colPelaksanaanX, pillY, pillW, pillH, 8);
        ctx.fillStyle = '#FFF1F2';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = '#FECDD3';
        ctx.stroke();

        ctx.fillStyle = '#BE123C';
        ctx.font = '700 11.5px system-ui, -apple-system, sans-serif';
        const pelW = ctx.measureText(pelText).width;
        ctx.fillText(pelText, colPelaksanaanX + (pillW - pelW) / 2, ry + 26);

        const ketText = "Udzur Syar'i";
        ctx.fillStyle = '#BE123C';
        ctx.font = '700 12px system-ui, -apple-system, sans-serif';
        const ketW = ctx.measureText(ketText).width;
        ctx.fillText(ketText, colStatusRightX - ketW, ry + 27);
      } else {
        ctx.fillStyle = '#94A3B8';
        ctx.font = '600 13px system-ui, -apple-system, sans-serif';
        ctx.fillText('-', colPelaksanaanX + 8, ry + 27);

        if (slotState === 'missed_punished') {
          const missText = 'Tidak Melapor';
          ctx.fillStyle = '#DC2626';
          ctx.font = '700 12.5px system-ui, -apple-system, sans-serif';
          const missW = ctx.measureText(missText).width;
          ctx.fillText(missText, colStatusRightX - missW, ry + 27);
        } else {
          const emptyText = slotState === 'open' ? 'Sedang Dibuka' : 'Belum Waktunya';
          ctx.fillStyle = '#94A3B8';
          ctx.font = '600 12px system-ui, -apple-system, sans-serif';
          const emptyW = ctx.measureText(emptyText).width;
          ctx.fillText(emptyText, colStatusRightX - emptyW, ry + 27);
        }
      }
    }
  });

  // Footer timestamp
  const footY = y + tableHeaderH + tableBodyH + 22;
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`Dicetak: ${printedAtLabel}`, innerX, footY);

  return triggerCanvasPngDownload(canvas, filename);
}

export interface SantriOverallReportPngInput {
  santri: {
    nama_lengkap: string;
    kelas: string;
    kamar: string;
    kelas_kamar: string;
  };
  logs: DailyLogRow[];
  periodLabel: string;
  periodSlug?: string;
  printedAtLabel: string;
  sholatWindows?: SholatWindowsMap | null;
  todayWib?: string;
  currentWibMinutes?: number;
  haidPeriods?: HaidPeriodRow[] | null;
}

export function downloadSantriOverallReportCardPng({
  santri,
  logs,
  periodLabel,
  periodSlug,
  printedAtLabel,
  sholatWindows,
  todayWib,
  currentWibMinutes,
  haidPeriods,
}: SantriOverallReportPngInput): PngDownloadResult {
  const nowMs = Date.now();
  const resolvedTodayWib = todayWib || getWibDateFromMs(nowMs);
  const resolvedWibMinutes =
    typeof currentWibMinutes === 'number' ? currentWibMinutes : getWibMinutesFromMs(nowMs);
  const safePeriod = slugifyFilename(periodSlug || 'semua');
  const filename = `laporan-keseluruhan-${slugifyFilename(santri.nama_lengkap)}-${safePeriod}.png`;

  let totalSlotsFilled = 0;
  let totalJamaah = 0;
  let totalMunfarid = 0;
  let totalHaid = 0;
  let totalLate = 0;
  let totalOnTime = 0;
  let totalMissed = 0;

  const perSlotStats = new Map<
    string,
    {
      total: number;
      jamaah: number;
      munfarid: number;
      haid: number;
      onTime: number;
      late: number;
      missed: number;
    }
  >();
  for (const s of SHOLAT_LIST) {
    perSlotStats.set(s.key, {
      total: 0,
      jamaah: 0,
      munfarid: 0,
      haid: 0,
      onTime: 0,
      late: 0,
      missed: 0,
    });
  }

  for (const log of logs) {
    for (const s of SHOLAT_LIST) {
      const entry = log.sholat_data?.[s.key];
      const st = perSlotStats.get(s.key)!;
      if (!entry) {
        const slotState = getSlotWindowState({
          slotKey: s.key,
          tanggal: log.tanggal,
          todayWib: resolvedTodayWib,
          currentWibMinutes: resolvedWibMinutes,
          windows: sholatWindows,
          entry: null,
          haidPeriods,
        });
        if (slotState === 'haid') {
          totalHaid += 1;
          st.haid += 1;
        } else if (slotState === 'missed_punished') {
          totalMissed += 1;
          st.missed += 1;
        }
        continue;
      }
      totalSlotsFilled += 1;
      st.total += 1;
      if (entry.status === 'Jamaah') {
        totalJamaah += 1;
        st.jamaah += 1;
      } else {
        totalMunfarid += 1;
        st.munfarid += 1;
      }
      if (entry.is_late_report) {
        totalLate += 1;
        st.late += 1;
      } else {
        totalOnTime += 1;
        st.onTime += 1;
      }
    }
  }

  const width = 680;
  const pad = 20;
  const cardW = width - pad * 2; // 640
  const innerX = pad + 24; // 44
  const innerW = cardW - 48; // 592

  const headerH = 92;
  const kpiGap = 10;
  const kpiW = (innerW - kpiGap) / 2;
  const kpiH = 68;
  const kpiGridH = kpiH * 2 + kpiGap; // 146
  const tableHeaderH = 38;
  const rowH = 42;
  const tableBodyH = (SHOLAT_LIST.length + 1) * rowH; // 7 rows + 1 total row
  const footerH = 34;

  const height =
    pad * 2 + headerH + 16 + kpiGridH + 14 + tableHeaderH + tableBodyH + 14 + footerH;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { ok: false, filename, error: 'Canvas tidak didukung oleh perangkat ini.' };
  }
  ctx.scale(scale, scale);

  // Outer neutral backdrop
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Main rounded card
  const cardH = height - pad * 2;
  drawRoundedRect(ctx, pad, pad, cardW, cardH, 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  // Emerald header strip
  ctx.save();
  drawRoundedRect(ctx, pad, pad, cardW, cardH, 20);
  ctx.clip();
  ctx.fillStyle = '#059669';
  ctx.fillRect(pad, pad, cardW, headerH);
  ctx.restore();

  ctx.fillStyle = '#D1FAE5';
  ctx.font = '600 11.5px system-ui, -apple-system, sans-serif';
  ctx.fillText('TOTAL LAPORAN SHOLAT KESELURUHAN', innerX, pad + 30);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(truncateCanvasText(ctx, santri.nama_lengkap, innerW), innerX, pad + 58);

  const kelasText =
    santri.kelas || santri.kamar
      ? `${santri.kelas ? `Kelas ${santri.kelas}` : ''}${
          santri.kelas && santri.kamar ? ' · ' : ''
        }${santri.kamar ? `Kamar ${santri.kamar}` : ''}`
      : santri.kelas_kamar;
  ctx.fillStyle = '#ECFDF5';
  ctx.font = '500 12px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    truncateCanvasText(ctx, `${kelasText} · Periode: ${periodLabel}`, innerW),
    innerX,
    pad + 78
  );

  let y = pad + headerH + 16;

  // 2x2 Summary KPI Grid
  const totalPossible = logs.length * SHOLAT_LIST.length;
  const fillRate = totalPossible > 0 ? Math.round((totalSlotsFilled / totalPossible) * 100) : 0;
  const jamaahPct = totalSlotsFilled > 0 ? Math.round((totalJamaah / totalSlotsFilled) * 100) : 0;

  const kpis = [
    {
      label: 'TOTAL HARI MELAPOR',
      value: `${logs.length} Hari`,
      sub: logs.length > 0 ? `${fillRate}% kelengkapan` : 'Belum ada data',
      bg: '#F8FAFC',
      border: '#E2E8F0',
      valColor: '#0F172A',
    },
    {
      label: 'TOTAL SHOLAT TERISI',
      value: `${totalSlotsFilled} / ${totalPossible}`,
      sub:
        totalHaid > 0
          ? `${totalHaid} waktu udzur haid (bebas bolos)`
          : `${SHOLAT_LIST.length} waktu sholat per hari`,
      bg: '#F8FAFC',
      border: '#E2E8F0',
      valColor: '#0F172A',
    },
    {
      label: 'JAMAAH / MUNFARID',
      value: `${totalJamaah} Jamaah · ${totalMunfarid} Munfarid`,
      sub: `${jamaahPct}% dilaksanakan berjamaah`,
      bg: '#ECFDF5',
      border: '#A7F3D0',
      valColor: '#047857',
    },
    totalMissed > 0
      ? {
          label: 'KEHADIRAN & KETEPATAN',
          value: `${totalMissed} Tidak Melapor`,
          sub: `${totalOnTime} tepat waktu${totalLate > 0 ? ` · ${totalLate} telat` : ''}`,
          bg: '#FFF1F2',
          border: '#FECDD3',
          valColor: '#BE123C',
        }
      : {
          label: 'KETEPATAN WAKTU',
          value: `${totalOnTime} Tepat Waktu`,
          sub: totalLate > 0 ? `${totalLate} telat` : '0 tidak melapor',
          bg: totalLate > 0 ? '#FFFBEB' : '#F8FAFC',
          border: totalLate > 0 ? '#FDE68A' : '#E2E8F0',
          valColor: totalLate > 0 ? '#B45309' : '#047857',
        },
  ];

  kpis.forEach((kpi, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const kx = innerX + col * (kpiW + kpiGap);
    const ky = y + row * (kpiH + kpiGap);

    drawRoundedRect(ctx, kx, ky, kpiW, kpiH, 12);
    ctx.fillStyle = kpi.bg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = kpi.border;
    ctx.stroke();

    ctx.fillStyle = '#64748B';
    ctx.font = '700 10px system-ui, -apple-system, sans-serif';
    ctx.fillText(kpi.label, kx + 14, ky + 19);

    ctx.fillStyle = kpi.valColor;
    ctx.font = '700 16px system-ui, -apple-system, sans-serif';
    ctx.fillText(truncateCanvasText(ctx, kpi.value, kpiW - 28), kx + 14, ky + 41);

    ctx.fillStyle = '#64748B';
    ctx.font = '500 11px system-ui, -apple-system, sans-serif';
    ctx.fillText(truncateCanvasText(ctx, kpi.sub, kpiW - 28), kx + 14, ky + 58);
  });

  // 7-Sholat Totals Table + Total Keseluruhan Row
  y += kpiGridH + 14;
  drawRoundedRect(ctx, innerX, y, innerW, tableHeaderH + tableBodyH, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  ctx.save();
  drawRoundedRect(ctx, innerX, y, innerW, tableHeaderH + tableBodyH, 12);
  ctx.clip();
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(innerX, y, innerW, tableHeaderH);
  ctx.restore();

  const colJamaahCenterX = innerX + 165;
  const colMunfaridCenterX = innerX + 240;
  const colHaidCenterX = innerX + 305;
  const colTepatCenterX = innerX + 375;
  const colMissedCenterX = innerX + 465;
  const colTelatRightX = innerX + innerW - 16;

  const drawCenteredText = (
    text: string,
    centerX: number,
    baselineY: number
  ) => {
    const w = ctx.measureText(text).width;
    ctx.fillText(text, centerX - w / 2, baselineY);
  };

  ctx.fillStyle = '#475569';
  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  ctx.fillText('Waktu Sholat', innerX + 16, y + 23);
  drawCenteredText('Jamaah', colJamaahCenterX, y + 23);
  drawCenteredText('Munfarid', colMunfaridCenterX, y + 23);
  drawCenteredText('Haid', colHaidCenterX, y + 23);
  drawCenteredText('Tepat', colTepatCenterX, y + 23);
  drawCenteredText('Tdk Lapor', colMissedCenterX, y + 23);
  const hdrTelat = 'Telat';
  const hdrTelatW = ctx.measureText(hdrTelat).width;
  ctx.fillText(hdrTelat, colTelatRightX - hdrTelatW, y + 23);

  SHOLAT_LIST.forEach((slot, idx) => {
    const ry = y + tableHeaderH + idx * rowH;
    const st = perSlotStats.get(slot.key)!;

    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(innerX, ry, innerW, 1);

    if (idx % 2 === 1) {
      ctx.save();
      drawRoundedRect(ctx, innerX, y, innerW, tableHeaderH + tableBodyH, 12);
      ctx.clip();
      ctx.fillStyle = '#FAFBFD';
      ctx.fillRect(innerX, ry + 1, innerW, rowH - 1);
      ctx.restore();
    }

    // Prayer name
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 13px system-ui, -apple-system, sans-serif';
    ctx.fillText(slot.label, innerX + 16, ry + 26);

    // Jamaah count
    ctx.fillStyle = '#047857';
    ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    drawCenteredText(`${st.jamaah}`, colJamaahCenterX, ry + 26);

    // Munfarid count
    ctx.fillStyle = '#334155';
    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    drawCenteredText(`${st.munfarid}`, colMunfaridCenterX, ry + 26);

    // Haid count
    ctx.fillStyle = st.haid > 0 ? '#BE123C' : '#94A3B8';
    ctx.font = st.haid > 0 ? '700 12px ui-monospace, SFMono-Regular, Menlo, monospace' : '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    drawCenteredText(`${st.haid}`, colHaidCenterX, ry + 26);

    // Tepat Waktu count
    ctx.fillStyle = '#059669';
    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    drawCenteredText(`${st.onTime}`, colTepatCenterX, ry + 26);

    // Tidak Melapor count
    ctx.fillStyle = st.missed > 0 ? '#DC2626' : '#94A3B8';
    ctx.font = st.missed > 0 ? '700 12px ui-monospace, SFMono-Regular, Menlo, monospace' : '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    drawCenteredText(`${st.missed}`, colMissedCenterX, ry + 26);

    // Telat count
    const telatTxt = `${st.late}`;
    ctx.fillStyle = st.late > 0 ? '#B45309' : '#94A3B8';
    ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    const telatW = ctx.measureText(telatTxt).width;
    ctx.fillText(telatTxt, colTelatRightX - telatW, ry + 26);
  });

  // Total Keseluruhan row
  const totalRy = y + tableHeaderH + SHOLAT_LIST.length * rowH;
  ctx.save();
  drawRoundedRect(ctx, innerX, y, innerW, tableHeaderH + tableBodyH, 12);
  ctx.clip();
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(innerX, totalRy, innerW, rowH);
  ctx.restore();
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(innerX, totalRy, innerW, 1.5);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 12.5px system-ui, -apple-system, sans-serif';
  ctx.fillText('Total Keseluruhan', innerX + 16, totalRy + 26);

  ctx.fillStyle = '#047857';
  ctx.font = '700 12.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  drawCenteredText(`${totalJamaah}`, colJamaahCenterX, totalRy + 26);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 12.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  drawCenteredText(`${totalMunfarid}`, colMunfaridCenterX, totalRy + 26);

  ctx.fillStyle = totalHaid > 0 ? '#BE123C' : '#64748B';
  ctx.font = '700 12.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  drawCenteredText(`${totalHaid}`, colHaidCenterX, totalRy + 26);

  ctx.fillStyle = '#059669';
  ctx.font = '700 12.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  drawCenteredText(`${totalOnTime}`, colTepatCenterX, totalRy + 26);

  ctx.fillStyle = totalMissed > 0 ? '#DC2626' : '#64748B';
  ctx.font = '700 12.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  drawCenteredText(`${totalMissed}`, colMissedCenterX, totalRy + 26);

  const totalTelatTxt = `${totalLate}`;
  ctx.fillStyle = totalLate > 0 ? '#B45309' : '#64748B';
  ctx.font = '700 12.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  const totalTelatW = ctx.measureText(totalTelatTxt).width;
  ctx.fillText(totalTelatTxt, colTelatRightX - totalTelatW, totalRy + 26);

  // Footer timestamp
  const footY = y + tableHeaderH + tableBodyH + 22;
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(`Dicetak: ${printedAtLabel}`, innerX, footY);

  return triggerCanvasPngDownload(canvas, filename);
}

