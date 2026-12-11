import { SHOLAT_LIST } from '../types/ibadah';
import type { AuditHistoryItem, UstadzahDailyLogView } from '../types/ibadah';
import { formatWibDate, formatWibTime } from './api';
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

function triggerCanvasPngDownload(canvas: HTMLCanvasElement, filename: string) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}...`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
}

export function downloadCredentialCardPng(cred: CreatedCredential) {
  const width = 760;
  const height = 460;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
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

  triggerCanvasPngDownload(canvas, `kartu-login-${slugifyFilename(cred.nama_lengkap)}.png`);
}

export function downloadDailyLogCardPng(
  log: UstadzahDailyLogView,
  auditItems: AuditHistoryItem[] = []
) {
  const shownAudits = auditItems.slice(0, 4);
  const hasAlerts = log.anomaly_flags.length > 0;
  const width = 820;
  const baseHeight = 668;
  const alertHeight = hasAlerts ? 66 : 0;
  const auditHeight = shownAudits.length > 0 ? 74 + shownAudits.length * 28 : 54;
  const height = baseHeight + alertHeight + auditHeight;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  // Canvas background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  const pad = 28;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;

  drawRoundedRect(ctx, pad, pad, cardW, cardH, 22);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  // Header strip
  ctx.save();
  drawRoundedRect(ctx, pad, pad, cardW, cardH, 22);
  ctx.clip();
  ctx.fillStyle = '#059669';
  ctx.fillRect(pad, pad, cardW, 96);
  ctx.restore();

  ctx.fillStyle = '#D1FAE5';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  ctx.fillText('LAPORAN SHOLAT HARIAN SANTRI', pad + 32, pad + 34);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(truncateCanvasText(ctx, log.nama_lengkap, cardW - 64), pad + 32, pad + 64);

  ctx.fillStyle = '#ECFDF5';
  ctx.font = '500 13px system-ui, -apple-system, sans-serif';
  const metaLine = `${log.kelas ? `Kelas ${log.kelas}` : ''}${log.kelas && log.kamar ? ' · ' : ''}${log.kamar ? `Kamar ${log.kamar}` : ''} · ${formatWibDate(log.tanggal)}`;
  ctx.fillText(truncateCanvasText(ctx, metaLine, cardW - 64), pad + 32, pad + 84);

  let y = pad + 124;

  // Alert box if anomaly/late flags exist
  if (hasAlerts) {
    drawRoundedRect(ctx, pad + 32, y, cardW - 64, 52, 12);
    ctx.fillStyle = '#FFFBEB';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#FDE68A';
    ctx.stroke();

    ctx.fillStyle = '#92400E';
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.fillText('Catatan Sistem:', pad + 48, y + 21);

    ctx.font = '500 12px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      truncateCanvasText(ctx, log.anomaly_flags.join(' · '), cardW - 96),
      pad + 48,
      y + 40
    );
    y += alertHeight;
  }

  // Rincian 5 Waktu header
  const entries = Object.values(log.sholat_data || {});
  const jamaahCount = entries.filter((e) => e?.status === 'Jamaah').length;
  const munfaridCount = entries.filter((e) => e?.status === 'Munfarid').length;

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 15px system-ui, -apple-system, sans-serif';
  ctx.fillText('Rincian Sholat Harian (WIB)', pad + 32, y);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  const sumTxt = `${entries.length}/${SHOLAT_LIST.length} Waktu · ${jamaahCount} Jamaah · ${munfaridCount} Munfarid`;
  const sumW = ctx.measureText(sumTxt).width;
  ctx.fillText(sumTxt, pad + cardW - 32 - sumW, y);

  y += 16;

  // Table box
  const rowH = 54;
  const tableH = rowH * SHOLAT_LIST.length;
  drawRoundedRect(ctx, pad + 32, y, cardW - 64, tableH, 14);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  SHOLAT_LIST.forEach((slot, idx) => {
    const ry = y + idx * rowH;
    if (idx > 0) {
      ctx.fillStyle = '#F1F5F9';
      ctx.fillRect(pad + 32, ry, cardW - 64, 1);
    }

    const entry = log.sholat_data[slot.key];
    ctx.fillStyle = '#0F172A';
    ctx.font = '600 15px system-ui, -apple-system, sans-serif';
    ctx.fillText(slot.label, pad + 52, ry + 32);

    if (entry) {
      ctx.fillStyle = entry.status === 'Jamaah' ? '#047857' : '#1E293B';
      ctx.font = '700 14px system-ui, -apple-system, sans-serif';
      ctx.fillText(entry.status, pad + 360, ry + 32);

      const timeStr = formatWibTime(entry.reported_at);
      ctx.fillStyle = '#475569';
      ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(timeStr, pad + 490, ry + 32);

      if (entry.is_late_report) {
        ctx.fillStyle = '#B45309';
        ctx.font = '700 11px system-ui, -apple-system, sans-serif';
        ctx.fillText('Terlambat', pad + 605, ry + 32);
      } else {
        ctx.fillStyle = '#059669';
        ctx.font = '600 11px system-ui, -apple-system, sans-serif';
        ctx.fillText('Tepat Waktu', pad + 600, ry + 32);
      }
    } else {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 13px system-ui, -apple-system, sans-serif';
      ctx.fillText('Belum dilaporkan', pad + 520, ry + 32);
    }
  });

  y += tableH + 28;

  // Footer Audit summary
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 13px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Riwayat Edit (${log.edit_count}x perubahan)`, pad + 32, y);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  const submitTxt = `Submit pertama: ${formatWibTime(log.submitted_at)}`;
  const submitW = ctx.measureText(submitTxt).width;
  ctx.fillText(submitTxt, pad + cardW - 32 - submitW, y);

  y += 18;
  if (shownAudits.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '500 12px system-ui, -apple-system, sans-serif';
    ctx.fillText('Tidak ada perubahan setelah laporan pertama dikirim.', pad + 32, y + 12);
  } else {
    shownAudits.forEach((aud, i) => {
      const ay = y + i * 26;
      ctx.fillStyle = '#334155';
      ctx.font = '600 12px system-ui, -apple-system, sans-serif';
      const label = `${aud.field_changed}: ${aud.old_value || '(kosong)'} -> ${aud.new_value}`;
      ctx.fillText(truncateCanvasText(ctx, label, cardW - 180), pad + 32, ay + 12);

      ctx.fillStyle = '#64748B';
      ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tStr = formatWibTime(aud.changed_at);
      const tW = ctx.measureText(tStr).width;
      ctx.fillText(tStr, pad + cardW - 32 - tW, ay + 12);
    });
  }

  triggerCanvasPngDownload(
    canvas,
    `laporan-sholat-${slugifyFilename(log.nama_lengkap)}-${log.tanggal}.png`
  );
}
