import { SHOLAT_LIST } from '../types/ibadah';
import type { AuditHistoryItem, DailyLogRow, UstadzahDailyLogView } from '../types/ibadah';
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
  const triggerLink = (href: string, revokeAfter = false) => {
    const link = document.createElement('a');
    link.href = href;
    link.setAttribute('download', filename);
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    if (revokeAfter) {
      setTimeout(() => URL.revokeObjectURL(href), 1500);
    }
  };

  if (typeof canvas.toBlob === 'function') {
    canvas.toBlob((blob) => {
      if (blob) {
        const url = URL.createObjectURL(blob);
        triggerLink(url, true);
        return;
      }
      try {
        triggerLink(canvas.toDataURL('image/png'));
      } catch {
        // Ignore download failures
      }
    }, 'image/png');
    return;
  }

  try {
    triggerLink(canvas.toDataURL('image/png'));
  } catch {
    // Ignore download failures
  }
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

function formatCompactWibDate(dateStr: string): { dateLabel: string; dayLabel: string } {
  try {
    const d = new Date(`${dateStr}T00:00:00+07:00`);
    const dateLabel = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
    const dayLabel = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'long',
    }).format(d);
    return { dateLabel, dayLabel };
  } catch {
    return { dateLabel: dateStr, dayLabel: '' };
  }
}

function formatCompactWibHHMM(isoString?: string | null): string {
  if (!isoString) return '';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(isoString));
  } catch {
    return '';
  }
}

export interface SantriFullReportPngInput {
  santri: {
    nama_lengkap: string;
    kelas: string;
    kamar: string;
    kelas_kamar: string;
  };
  logs: DailyLogRow[];
  periodLabel: string;
  printedAtLabel: string;
}

export function downloadSantriFullReportCardPng({
  santri,
  logs,
  periodLabel,
  printedAtLabel,
}: SantriFullReportPngInput) {
  const MAX_PNG_ROWS = 120;
  const shownLogs = logs.slice(0, MAX_PNG_ROWS);
  const wasTruncated = logs.length > MAX_PNG_ROWS;

  let totalSlotsFilled = 0;
  let totalJamaah = 0;
  let totalMunfarid = 0;
  let totalLate = 0;
  let totalOnTime = 0;

  const perSlotStats = new Map<
    string,
    { total: number; jamaah: number; munfarid: number; late: number }
  >();
  for (const s of SHOLAT_LIST) {
    perSlotStats.set(s.key, { total: 0, jamaah: 0, munfarid: 0, late: 0 });
  }

  for (const log of logs) {
    for (const s of SHOLAT_LIST) {
      const entry = log.sholat_data?.[s.key];
      if (!entry) continue;
      totalSlotsFilled += 1;
      const st = perSlotStats.get(s.key)!;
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
      }
    }
  }

  const width = 1000;
  const pad = 26;
  const cardW = width - pad * 2; // 948
  const innerX = pad + 26; // 52
  const innerW = cardW - 52; // 896

  const headerH = 104;
  const kpiSectionH = 92;
  const slotSectionH = 112;
  const tableHeaderH = 38;
  const rowH = 44;
  const emptyBoxH = 88;
  const tableBodyH = shownLogs.length > 0 ? shownLogs.length * rowH : emptyBoxH;
  const footerH = wasTruncated ? 62 : 44;

  const totalCardContentH =
    headerH + 22 + kpiSectionH + slotSectionH + 26 + tableHeaderH + tableBodyH + footerH;
  const height = pad * 2 + totalCardContentH;
  const scale = height > 5200 ? 1.5 : 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  // Outer neutral backdrop
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Main rounded card
  const cardH = height - pad * 2;
  drawRoundedRect(ctx, pad, pad, cardW, cardH, 22);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  // Emerald header strip
  ctx.save();
  drawRoundedRect(ctx, pad, pad, cardW, cardH, 22);
  ctx.clip();
  ctx.fillStyle = '#059669';
  ctx.fillRect(pad, pad, cardW, headerH);
  ctx.restore();

  ctx.fillStyle = '#D1FAE5';
  ctx.font = '600 12px system-ui, -apple-system, sans-serif';
  ctx.fillText('KARTU LAPORAN SHOLAT LENGKAP SANTRI', innerX, pad + 34);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(truncateCanvasText(ctx, santri.nama_lengkap, innerW - 220), innerX, pad + 64);

  const kelasText = santri.kelas || santri.kamar
    ? `${santri.kelas ? `Kelas ${santri.kelas}` : ''}${santri.kelas && santri.kamar ? ' · ' : ''}${santri.kamar ? `Kamar ${santri.kamar}` : ''}`
    : santri.kelas_kamar;
  ctx.fillStyle = '#ECFDF5';
  ctx.font = '500 13px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    truncateCanvasText(ctx, `${kelasText} · Periode: ${periodLabel}`, innerW - 220),
    innerX,
    pad + 86
  );

  // Printed timestamp top-right
  ctx.fillStyle = '#ECFDF5';
  ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
  const printTxt = `Dicetak: ${printedAtLabel}`;
  const printW = ctx.measureText(printTxt).width;
  ctx.fillText(printTxt, innerX + innerW - printW, pad + 34);

  let y = pad + headerH + 22;

  // 4 Summary KPI Boxes
  const kpiGap = 12;
  const kpiW = (innerW - kpiGap * 3) / 4;
  const kpiH = 72;
  const totalPossible = logs.length * SHOLAT_LIST.length;
  const fillRate = totalPossible > 0 ? Math.round((totalSlotsFilled / totalPossible) * 100) : 0;

  const kpis = [
    {
      label: 'HARI MELAPOR',
      value: `${logs.length} Hari`,
      sub: logs.length > 0 ? `${fillRate}% kelengkapan` : 'Belum ada data',
      bg: '#F8FAFC',
      border: '#E2E8F0',
      valColor: '#0F172A',
    },
    {
      label: 'TOTAL WAKTU TERISI',
      value: `${totalSlotsFilled} / ${totalPossible}`,
      sub: `${SHOLAT_LIST.length} waktu per hari`,
      bg: '#F8FAFC',
      border: '#E2E8F0',
      valColor: '#0F172A',
    },
    {
      label: 'JAMAAH / MUNFARID',
      value: `${totalJamaah} J · ${totalMunfarid} M`,
      sub:
        totalSlotsFilled > 0
          ? `${Math.round((totalJamaah / totalSlotsFilled) * 100)}% berjamaah`
          : '0% berjamaah',
      bg: '#ECFDF5',
      border: '#A7F3D0',
      valColor: '#047857',
    },
    {
      label: 'KETEPATAN WAKTU',
      value: `${totalOnTime} Tepat`,
      sub: `${totalLate} terlambat lapor`,
      bg: totalLate > 0 ? '#FFFBEB' : '#F8FAFC',
      border: totalLate > 0 ? '#FDE68A' : '#E2E8F0',
      valColor: totalLate > 0 ? '#B45309' : '#047857',
    },
  ];

  kpis.forEach((kpi, idx) => {
    const kx = innerX + idx * (kpiW + kpiGap);
    drawRoundedRect(ctx, kx, y, kpiW, kpiH, 12);
    ctx.fillStyle = kpi.bg;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = kpi.border;
    ctx.stroke();

    ctx.fillStyle = '#64748B';
    ctx.font = '700 10px system-ui, -apple-system, sans-serif';
    ctx.fillText(kpi.label, kx + 14, y + 20);

    ctx.fillStyle = kpi.valColor;
    ctx.font = '700 17px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(truncateCanvasText(ctx, kpi.value, kpiW - 28), kx + 14, y + 44);

    ctx.fillStyle = '#64748B';
    ctx.font = '500 11px system-ui, -apple-system, sans-serif';
    ctx.fillText(truncateCanvasText(ctx, kpi.sub, kpiW - 28), kx + 14, y + 61);
  });

  y += kpiSectionH;

  // Per-Sholat Breakdown (7 boxes)
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 13px system-ui, -apple-system, sans-serif';
  ctx.fillText('Rekap per Waktu Sholat', innerX, y + 10);

  const slotGap = 8;
  const slotBoxW = (innerW - slotGap * (SHOLAT_LIST.length - 1)) / SHOLAT_LIST.length;
  const slotBoxY = y + 20;
  const slotBoxH = 68;

  SHOLAT_LIST.forEach((slot, idx) => {
    const sx = innerX + idx * (slotBoxW + slotGap);
    const st = perSlotStats.get(slot.key)!;

    drawRoundedRect(ctx, sx, slotBoxY, slotBoxW, slotBoxH, 10);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.fillText(slot.label, sx + 10, slotBoxY + 20);

    ctx.fillStyle = '#047857';
    ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${st.jamaah}J · ${st.munfarid}M`, sx + 10, slotBoxY + 40);

    ctx.fillStyle = st.late > 0 ? '#B45309' : '#64748B';
    ctx.font = '500 10px system-ui, -apple-system, sans-serif';
    ctx.fillText(st.late > 0 ? `${st.late} telat` : `${st.total}x lapor`, sx + 10, slotBoxY + 57);
  });

  y += slotSectionH;

  // Daily Table Heading
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 13px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Rincian Harian Lengkap (${logs.length} Hari)`, innerX, y + 8);

  const tableY = y + 18;
  const dateColW = 156;
  const slotColW = 90;
  const summaryColW = innerW - dateColW - slotColW * SHOLAT_LIST.length; // 110

  // Outer table container
  drawRoundedRect(ctx, innerX, tableY, innerW, tableHeaderH + tableBodyH, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  // Table header background
  ctx.save();
  drawRoundedRect(ctx, innerX, tableY, innerW, tableHeaderH + tableBodyH, 12);
  ctx.clip();
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(innerX, tableY, innerW, tableHeaderH);
  ctx.restore();

  ctx.fillStyle = '#475569';
  ctx.font = '700 11px system-ui, -apple-system, sans-serif';
  ctx.fillText('Tanggal', innerX + 12, tableY + 23);

  SHOLAT_LIST.forEach((slot, idx) => {
    const cx = innerX + dateColW + idx * slotColW;
    const labelW = ctx.measureText(slot.label).width;
    ctx.fillText(slot.label, cx + (slotColW - labelW) / 2, tableY + 23);
  });

  const sumHdr = 'Ket.';
  const sumHdrW = ctx.measureText(sumHdr).width;
  ctx.fillText(
    sumHdr,
    innerX + dateColW + SHOLAT_LIST.length * slotColW + (summaryColW - sumHdrW) / 2,
    tableY + 23
  );

  if (shownLogs.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '500 13px system-ui, -apple-system, sans-serif';
    const emptyMsg = 'Belum ada laporan sholat yang tercatat pada periode ini.';
    const emptyW = ctx.measureText(emptyMsg).width;
    ctx.fillText(emptyMsg, innerX + (innerW - emptyW) / 2, tableY + tableHeaderH + 48);
  } else {
    shownLogs.forEach((log, rIdx) => {
      const ry = tableY + tableHeaderH + rIdx * rowH;

      // Subtle zebra background
      if (rIdx % 2 === 1) {
        ctx.save();
        drawRoundedRect(ctx, innerX, tableY, innerW, tableHeaderH + tableBodyH, 12);
        ctx.clip();
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(innerX, ry, innerW, rowH);
        ctx.restore();
      }

      // Row divider
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(innerX, ry, innerW, 1);

      // Date cell
      const { dateLabel, dayLabel } = formatCompactWibDate(log.tanggal);
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 11px system-ui, -apple-system, sans-serif';
      ctx.fillText(truncateCanvasText(ctx, dateLabel, dateColW - 20), innerX + 12, ry + 18);

      ctx.fillStyle = '#64748B';
      ctx.font = '500 10px system-ui, -apple-system, sans-serif';
      ctx.fillText(truncateCanvasText(ctx, dayLabel, dateColW - 20), innerX + 12, ry + 33);

      let filledDay = 0;
      let jamaahDay = 0;
      let lateDay = 0;

      // 7 Sholat cells
      SHOLAT_LIST.forEach((slot, sIdx) => {
        const cx = innerX + dateColW + sIdx * slotColW;
        const entry = log.sholat_data?.[slot.key];

        // Vertical column divider
        ctx.fillStyle = '#F1F5F9';
        ctx.fillRect(cx, ry, 1, rowH);

        if (!entry) {
          ctx.fillStyle = '#CBD5E1';
          ctx.font = '600 12px system-ui, -apple-system, sans-serif';
          const dashW = ctx.measureText('-').width;
          ctx.fillText('-', cx + (slotColW - dashW) / 2, ry + 26);
          return;
        }

        filledDay += 1;
        if (entry.status === 'Jamaah') jamaahDay += 1;
        if (entry.is_late_report) lateDay += 1;

        // Cell pill tint
        drawRoundedRect(ctx, cx + 5, ry + 5, slotColW - 10, rowH - 10, 7);
        ctx.fillStyle = entry.is_late_report
          ? '#FFFBEB'
          : entry.status === 'Jamaah'
            ? '#ECFDF5'
            : '#F1F5F9';
        ctx.fill();

        const statusTxt = `${entry.status}${entry.is_late_report ? '*' : ''}`;
        ctx.fillStyle = entry.is_late_report
          ? '#B45309'
          : entry.status === 'Jamaah'
            ? '#047857'
            : '#334155';
        ctx.font = '700 10px system-ui, -apple-system, sans-serif';
        const stW = ctx.measureText(statusTxt).width;
        ctx.fillText(statusTxt, cx + (slotColW - stW) / 2, ry + 19);

        const hhmm = formatCompactWibHHMM(entry.reported_at);
        if (hhmm) {
          ctx.fillStyle = '#64748B';
          ctx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
          const tw = ctx.measureText(hhmm).width;
          ctx.fillText(hhmm, cx + (slotColW - tw) / 2, ry + 32);
        }
      });

      // Summary column
      const sumX = innerX + dateColW + SHOLAT_LIST.length * slotColW;
      ctx.fillStyle = '#F1F5F9';
      ctx.fillRect(sumX, ry, 1, rowH);

      const countTxt = `${filledDay}/7 · ${jamaahDay}J`;
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      const cW = ctx.measureText(countTxt).width;
      ctx.fillText(countTxt, sumX + (summaryColW - cW) / 2, ry + 19);

      const noteTxt =
        lateDay > 0
          ? `${lateDay} Telat`
          : log.edit_count > 0
            ? `Edit ${log.edit_count}x`
            : 'Tepat';
      ctx.fillStyle = lateDay > 0 ? '#B45309' : log.edit_count > 0 ? '#64748B' : '#059669';
      ctx.font = '600 9.5px system-ui, -apple-system, sans-serif';
      const nW = ctx.measureText(noteTxt).width;
      ctx.fillText(noteTxt, sumX + (summaryColW - nW) / 2, ry + 33);
    });
  }

  // Footer note
  const footY = tableY + tableHeaderH + tableBodyH + 22;
  ctx.fillStyle = '#64748B';
  ctx.font = '500 11px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    'Keterangan: Hijau = Jamaah · Abu-abu = Munfarid · Tanda * = Terlambat lapor · Jam tercatat dalam WIB',
    innerX,
    footY
  );
  if (wasTruncated) {
    ctx.fillStyle = '#B45309';
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      `Menampilkan ${MAX_PNG_ROWS} hari terbaru dari total ${logs.length} hari tercatat.`,
      innerX,
      footY + 18
    );
  }

  triggerCanvasPngDownload(
    canvas,
    `kartu-laporan-lengkap-${slugifyFilename(santri.nama_lengkap)}.png`
  );
}
