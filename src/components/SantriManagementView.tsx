import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Download,
  KeyRound,
  Loader2,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { useMutabaahSync } from '../hooks/useMutabaahSync';
import {
  fetchSantriCredential,
  formatWibTime,
} from '../lib/api';
import type { CreatedCredential } from '../lib/api';
import { useBackHandler } from '../lib/backNavigation';
import {
  deliverPngExport,
  downloadCredentialCardPng,
  isNativeCapacitorApp,
} from '../lib/pngCards';
import type { SantriAccountRow } from '../types/ibadah';
import { PullToRefresh } from './PullToRefresh';

interface SantriManagementViewProps {
  token: string | null;
  userId?: string;
  onSantriChanged?: (deletedSantriId?: string) => void;
}

export const SantriManagementView: React.FC<SantriManagementViewProps> = ({
  token,
  onSantriChanged,
}) => {
  const {
    snapshot,
    syncNow,
    queueCreateSantri,
    queueToggleSantriActive,
    queueUpdateSantriPin,
    queueDeleteSantri,
  } = useMutabaahSync();
  const directoryScrollRef = React.useRef<HTMLDivElement | null>(null);

  const santris = snapshot.santriList;
  const loading = snapshot.isSyncing && santris.length === 0 && !snapshot.lastSyncedAt;

  const [namaLengkap, setNamaLengkap] = useState('');
  const [kelas, setKelas] = useState('');
  const [kamar, setKamar] = useState('');
  const [pinLogin, setPinLogin] = useState('');
  const [creating, setCreating] = useState(false);

  const [showDirectoryModal, setShowDirectoryModal] = useState(false);
  const [search, setSearch] = useState('');
  const [kelasFilter, setKelasFilter] = useState('');
  const [kamarFilter, setKamarFilter] = useState('');

  const [activeCredential, setActiveCredential] = useState<CreatedCredential | null>(null);
  const [loadingCredId, setLoadingCredId] = useState<string | null>(null);
  const [savingCredPng, setSavingCredPng] = useState(false);
  const [credNotice, setCredNotice] = useState('');
  const [credError, setCredError] = useState('');
  const [credPngPreview, setCredPngPreview] = useState<{
    dataUrl: string;
    blobUrl?: string;
    filename: string;
  } | null>(null);

  const [editPinTarget, setEditPinTarget] = useState<SantriAccountRow | null>(null);
  const [newPinValue, setNewPinValue] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<SantriAccountRow | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useBackHandler(showDirectoryModal, () => setShowDirectoryModal(false));
  useBackHandler(activeCredential !== null, () => {
    setActiveCredential(null);
    setCredNotice('');
    setCredError('');
    setCredPngPreview((prev) => {
      if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
      return null;
    });
  });
  useBackHandler(editPinTarget !== null, () => {
    setEditPinTarget(null);
    setNewPinValue('');
  });
  useBackHandler(confirmDeleteTarget !== null, () => setConfirmDeleteTarget(null));

  useEffect(() => {
    return () => {
      if (credPngPreview?.blobUrl) {
        URL.revokeObjectURL(credPngPreview.blobUrl);
      }
    };
  }, [credPngPreview?.blobUrl]);

  const closeCredentialModal = () => {
    setActiveCredential(null);
    setCredNotice('');
    setCredError('');
    setCredPngPreview((prev) => {
      if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
      return null;
    });
  };

  const handleDownloadCredentialPng = async () => {
    if (!activeCredential) return;
    setCredNotice('');
    setCredError('');
    setSavingCredPng(true);
    try {
      const result = downloadCredentialCardPng(activeCredential);
      const outcome = await deliverPngExport(
        result,
        `Kartu Login ${activeCredential.nama_lengkap}`
      );

      if (!outcome.ok || !outcome.dataUrl) {
        setCredError(outcome.error || 'Gagal membuat kartu login PNG.');
        return;
      }

      setCredPngPreview((prev) => {
        if (prev?.blobUrl && prev.blobUrl !== outcome.blobUrl) {
          URL.revokeObjectURL(prev.blobUrl);
        }
        return {
          dataUrl: outcome.dataUrl!,
          blobUrl: outcome.blobUrl,
          filename: outcome.filename,
        };
      });

      if (outcome.isNative) {
        if (outcome.nativeSavedOrShared) {
          setCredNotice('Kartu login PNG berhasil dibuat dan siap disimpan/dibagikan.');
        } else if (outcome.cancelled) {
          setCredNotice('Menu simpan ditutup. Ketuk Unduh PNG lagi untuk membagikan ulang.');
        } else if (outcome.error) {
          setCredError(outcome.error);
        }
        return;
      }

      if (outcome.isEmbeddedFrame) {
        setCredNotice(
          'Kartu PNG siap di bawah. Jika browser preview menahan unduhan otomatis, tekan tahan / klik kanan gambar untuk menyimpan.'
        );
      } else {
        setCredNotice('Kartu login PNG berhasil diunduh.');
      }
    } finally {
      setSavingCredPng(false);
    }
  };

  const handleRefreshSantris = async () => {
    await syncNow({ bypassCooldown: true, manual: true });
  };

  const kelasOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of santris) {
      const val = (s.kelas || '').trim();
      if (val) set.add(val);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [santris]);

  const kamarOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of santris) {
      const val = (s.kamar || '').trim();
      if (val) set.add(val);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [santris]);

  const filteredSantris = useMemo(() => {
    const q = search.trim().toLowerCase();
    return santris.filter((s) => {
      if (kelasFilter && (s.kelas || '').trim() !== kelasFilter) return false;
      if (kamarFilter && (s.kamar || '').trim() !== kamarFilter) return false;
      if (!q) return true;
      return (
        s.nama_lengkap.toLowerCase().includes(q) ||
        (s.kelas || '').toLowerCase().includes(q) ||
        (s.kamar || '').toLowerCase().includes(q)
      );
    });
  }, [santris, search, kelasFilter, kamarFilter]);

  const handleCreateSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setCreating(true);
    try {
      const res = await queueCreateSantri({
        nama_lengkap: namaLengkap,
        kelas,
        kamar,
        pin: pinLogin,
      });
      if (!res.ok || !res.credential) {
        setFeedback({
          type: 'error',
          text: res.error || 'Gagal menambahkan santri.',
        });
        return;
      }
      setNamaLengkap('');
      setKelas('');
      setKamar('');
      setPinLogin('');
      setActiveCredential(res.credential);
      setFeedback({
        type: 'success',
        text: res.queuedOffline
          ? `Akun ${res.credential.nama_lengkap} disimpan di antrian lokal (offline) & akan dikirim otomatis saat online.`
          : `Akun ${res.credential.nama_lengkap} berhasil dibuat.`,
      });
      onSantriChanged?.();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menambahkan santri.',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleOpenCredentialCard = async (s: SantriAccountRow) => {
    setFeedback(null);
    if (!snapshot.isOnline) {
      setFeedback({
        type: 'error',
        text: 'Koneksi internet diperlukan untuk mengambil kartu PIN tersimpan.',
      });
      return;
    }
    setLoadingCredId(s.id);
    try {
      const res = await fetchSantriCredential(token, s.id);
      setActiveCredential(res.credential);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengambil kartu kredensial santri.',
      });
    } finally {
      setLoadingCredId(null);
    }
  };

  const handleToggleActive = async (s: SantriAccountRow) => {
    setFeedback(null);
    try {
      const res = await queueToggleSantriActive(s.id, !s.is_active);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'Gagal mengubah status aktif.',
        });
        return;
      }
      onSantriChanged?.(s.is_active ? s.id : undefined);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengubah status aktif.',
      });
    }
  };

  const handleSavePinChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPinTarget) return;
    const cleanPin = newPinValue.replace(/\D/g, '');
    if (cleanPin.length < 4 || cleanPin.length > 6) {
      setFeedback({ type: 'error', text: 'PIN wajib 4–6 digit angka.' });
      return;
    }
    setSavingPin(true);
    setFeedback(null);
    try {
      const targetName = editPinTarget.nama_lengkap;
      const res = await queueUpdateSantriPin(editPinTarget.id, cleanPin);
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Gagal memperbarui PIN santri.' });
        return;
      }
      setEditPinTarget(null);
      setNewPinValue('');
      setFeedback({
        type: 'success',
        text: res.queuedOffline
          ? `Perubahan PIN ${targetName} disimpan di antrian lokal (offline).`
          : `PIN login ${targetName} berhasil diperbarui.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui PIN santri.',
      });
    } finally {
      setSavingPin(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTarget) return;
    setFeedback(null);
    setDeletingId(confirmDeleteTarget.id);
    try {
      const deletedId = confirmDeleteTarget.id;
      const deletedName = confirmDeleteTarget.nama_lengkap;
      const res = await queueDeleteSantri(deletedId);
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'Gagal menghapus akun santri.',
        });
        return;
      }
      onSantriChanged?.(deletedId);
      setConfirmDeleteTarget(null);
      setFeedback({
        type: 'success',
        text: res.queuedOffline
          ? `Penghapusan akun ${deletedName} dijadwalkan di antrian lokal (offline).`
          : `Akun santri ${deletedName} beserta seluruh riwayat laporannya telah dihapus permanen.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus akun santri.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <PullToRefresh onRefresh={handleRefreshSantris}>
      <div className="space-y-4">
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Form Pendaftaran Santri Baru (Kelas & Kamar Terpisah) */}
      <form
        onSubmit={handleCreateSingle}
        className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-emerald-600" />
          <h2 className="text-base font-semibold text-slate-900">Tambah Akun Santri Baru</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap</label>
            <input
              type="text"
              value={namaLengkap}
              onChange={(e) => setNamaLengkap(e.target.value)}
              placeholder="Masukkan nama lengkap"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-600 focus:outline-none"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Kelas</label>
            <input
              type="text"
              value={kelas}
              onChange={(e) => setKelas(e.target.value)}
              placeholder="Masukkan kelas"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-600 focus:outline-none"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Kamar</label>
            <input
              type="text"
              value={kamar}
              onChange={(e) => setKamar(e.target.value)}
              placeholder="Masukkan kamar"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-600 focus:outline-none"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">PIN Login (4–6 digit)</label>
            <input
              type="text"
              inputMode="numeric"
              pattern="\d{4,6}"
              maxLength={6}
              value={pinLogin}
              onChange={(e) => setPinLogin(e.target.value.replace(/\D/g, ''))}
              placeholder="4–6 digit angka"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 font-mono text-sm focus:border-emerald-600 focus:outline-none"
              required
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {creating && <Loader2 className="h-4 w-4 animate-spin" />}
            Daftarkan &amp; Buat Kredensial
          </button>
        </div>
      </form>

      {/* Panel/Kartu Minimalis untuk Membuka Data Semua Santri */}
      <button
        type="button"
        onClick={() => setShowDirectoryModal(true)}
        className="w-full group flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-left transition-all hover:border-emerald-300 hover:shadow-sm active:scale-[0.99]"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 transition-colors group-hover:bg-emerald-600 group-hover:text-white">
            <Users className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm sm:text-base font-bold text-slate-900">Data Semua Santri</div>
            <div className="text-xs text-slate-500 tabular-nums">
              {loading ? 'Memuat...' : `${santris.length} santri terdaftar`}
            </div>
          </div>
        </div>
        <ChevronRight className="h-5 w-5 text-slate-400 group-hover:text-emerald-600 shrink-0" />
      </button>

      {/* Unified Full Overlay: Data Semua Santri */}
      {showDirectoryModal && (
        <div className="fixed inset-0 z-40 flex flex-col bg-slate-50">
          {/* Top Bar: Hanya Judul "Data semua santri" */}
          <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6 pt-safe">
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Data semua santri
              </h2>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowDirectoryModal(false)}
                  aria-label="Tutup data semua santri"
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                  Tutup
                </button>
              </div>
            </div>
          </header>

          {/* Search & Separated Kelas / Kamar Filters */}
          <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
            <div className="mx-auto max-w-6xl grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="relative sm:col-span-6">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama, kelas, atau kamar..."
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-xs sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <select
                  value={kelasFilter}
                  onChange={(e) => setKelasFilter(e.target.value)}
                  aria-label="Filter kelas"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                >
                  <option value="">Semua Kelas</option>
                  {kelasOptions.map((k) => (
                    <option key={k} value={k}>
                      Kelas: {k}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <select
                  value={kamarFilter}
                  onChange={(e) => setKamarFilter(e.target.value)}
                  aria-label="Filter kamar"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                >
                  <option value="">Semua Kamar</option>
                  {kamarOptions.map((km) => (
                    <option key={km} value={km}>
                      Kamar: {km}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Unified Santri List */}
          <div ref={directoryScrollRef} className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 pb-safe">
            <PullToRefresh
              scrollContainerRef={directoryScrollRef}
              onRefresh={handleRefreshSantris}
            >
              <div className="mx-auto max-w-6xl space-y-3">
              {feedback && (
                <div
                  className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center gap-2 ${
                    feedback.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-red-200 bg-red-50 text-red-800'
                  }`}
                >
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                {loading ? (
                  <div className="px-4 py-14 text-center text-xs text-slate-500">
                    <Loader2 className="h-5 w-5 animate-spin text-emerald-600 mx-auto mb-2" />
                    Memuat data santri...
                  </div>
                ) : filteredSantris.length === 0 ? (
                  <div className="px-4 py-14 text-center text-xs text-slate-500">
                    {santris.length === 0
                      ? 'Belum ada akun santri yang didaftarkan.'
                      : 'Tidak ada santri yang sesuai dengan pencarian atau filter kelas/kamar.'}
                  </div>
                ) : (
                  <>
                    {/* Mobile Card List */}
                    <div className="divide-y divide-slate-100 md:hidden">
                      {filteredSantris.map((s) => (
                        <div key={s.id} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-slate-900 truncate">
                                {s.nama_lengkap}
                                {!s.is_active && (
                                  <span className="ml-2 text-[11px] font-medium text-red-600">(Nonaktif)</span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600">
                                <span>Kelas: <strong className="text-slate-800">{s.kelas || '-'}</strong></span>
                                <span>Kamar: <strong className="text-slate-800">{s.kamar || '-'}</strong></span>
                              </div>
                            </div>
                            <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                              {s.last_login_at ? formatWibTime(s.last_login_at) : 'Belum login'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={!s.has_credential_pin || loadingCredId === s.id}
                              onClick={() => handleOpenCredentialCard(s)}
                              className="min-h-[42px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                            >
                              {loadingCredId === s.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Download className="h-3.5 w-3.5" />
                              )}
                              Kartu PNG
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setEditPinTarget(s);
                                setNewPinValue('');
                              }}
                              className="min-h-[42px] inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
                              Ubah PIN
                            </button>

                            <button
                              type="button"
                              onClick={() => handleToggleActive(s)}
                              className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium ${
                                s.is_active
                                  ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              }`}
                            >
                              {s.is_active ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                              {s.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>

                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTarget(s)}
                              aria-label={`Hapus akun ${s.nama_lengkap}`}
                              className="min-h-[42px] inline-flex items-center justify-center gap-1 rounded-xl border border-red-200 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Hapus
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="px-4 py-3 font-semibold">Nama Lengkap</th>
                            <th className="px-4 py-3 font-semibold">Kelas</th>
                            <th className="px-4 py-3 font-semibold">Kamar</th>
                            <th className="px-4 py-3 font-semibold">Login Terakhir</th>
                            <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredSantris.map((s) => (
                            <tr key={s.id} className="hover:bg-slate-50/80">
                              <td className="px-4 py-3 font-semibold text-slate-900">
                                {s.nama_lengkap}
                                {!s.is_active && (
                                  <span className="ml-2 text-[11px] font-medium text-red-600">(Nonaktif)</span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-slate-700">{s.kelas || '-'}</td>
                              <td className="px-4 py-3 text-slate-700">{s.kamar || '-'}</td>
                              <td className="px-4 py-3 font-mono text-slate-500 tabular-nums">
                                {s.last_login_at ? formatWibTime(s.last_login_at) : 'Belum pernah'}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={!s.has_credential_pin || loadingCredId === s.id}
                                    onClick={() => handleOpenCredentialCard(s)}
                                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                                  >
                                    {loadingCredId === s.id ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Download className="h-3.5 w-3.5" />
                                    )}
                                    Kartu PNG
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditPinTarget(s);
                                      setNewPinValue('');
                                    }}
                                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                                  >
                                    <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
                                    PIN
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleActive(s)}
                                    className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-medium ${
                                      s.is_active
                                        ? 'border-slate-200 text-slate-600 hover:bg-slate-100'
                                        : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                    }`}
                                  >
                                    {s.is_active ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                                    {s.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTarget(s)}
                                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-medium text-red-700 hover:bg-red-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Hapus
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
              </div>
            </PullToRefresh>
          </div>
        </div>
      )}

      {/* Credential Card Modal (PNG Download / Share) */}
      {activeCredential && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-safe-modal sm:p-4">
          <div className="flex max-h-full sm:max-h-[90dvh] w-full max-w-md flex-col rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 shrink-0">
              <h3 className="text-base font-bold text-slate-900">Kartu Kredensial Login Santri</h3>
              <button
                type="button"
                onClick={closeCredentialModal}
                aria-label="Tutup kartu kredensial"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white">
                <div className="bg-emerald-600 px-4 py-3 text-white">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-100">
                    Mutabaah Harian Santri
                  </div>
                  <div className="text-base font-bold">Kartu Login Akun Santri</div>
                </div>
                <div className="p-4 space-y-3 text-xs">
                  <div>
                    <div className="text-[11px] font-medium text-slate-500">Nama Lengkap</div>
                    <div className="text-base font-bold text-slate-900">{activeCredential.nama_lengkap}</div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
                    <div>
                      <div className="text-[11px] font-medium text-slate-500">Kelas</div>
                      <div className="text-sm font-semibold text-slate-900">{activeCredential.kelas || '-'}</div>
                    </div>
                    <div>
                      <div className="text-[11px] font-medium text-slate-500">Kamar</div>
                      <div className="text-sm font-semibold text-slate-900">{activeCredential.kamar || '-'}</div>
                    </div>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-emerald-800">PIN Login Santri</span>
                    <span className="font-mono text-lg font-bold text-emerald-950 tracking-wider">
                      {activeCredential.pin_awal}
                    </span>
                  </div>
                </div>
              </div>

              {(credError || credNotice) && (
                <div
                  className={`rounded-xl border px-3 py-2 text-[11px] font-medium ${
                    credError
                      ? 'border-red-200 bg-red-50 text-red-800'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  {credError || credNotice}
                </div>
              )}

              {credPngPreview && !isNativeCapacitorApp() && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span className="font-semibold">Hasil Gambar PNG</span>
                    <a
                      href={credPngPreview.blobUrl || credPngPreview.dataUrl}
                      download={credPngPreview.filename}
                      className="font-semibold text-emerald-700 underline hover:text-emerald-900"
                    >
                      Unduh File PNG
                    </a>
                  </div>
                  <img
                    src={credPngPreview.dataUrl}
                    alt={`Kartu login ${activeCredential.nama_lengkap}`}
                    className="w-full h-auto rounded-lg border border-slate-200 bg-white"
                  />
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 px-5 py-3.5 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={closeCredentialModal}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={savingCredPng}
                onClick={() => void handleDownloadCredentialPng()}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {savingCredPng ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>{savingCredPng ? 'Menyiapkan...' : 'Unduh / Simpan PNG'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ubah PIN Modal */}
      {editPinTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-safe-modal sm:p-4">
          <form
            onSubmit={handleSavePinChange}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Ubah PIN Login</h3>
                  <p className="text-xs text-slate-500">{editPinTarget.nama_lengkap}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditPinTarget(null);
                  setNewPinValue('');
                }}
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                PIN Baru (4–6 digit angka)
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="\d{4,6}"
                maxLength={6}
                value={newPinValue}
                onChange={(e) => setNewPinValue(e.target.value.replace(/\D/g, ''))}
                placeholder="Masukkan PIN baru"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 font-mono text-sm focus:border-emerald-600 focus:outline-none"
                autoFocus
                required
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={savingPin}
                onClick={() => {
                  setEditPinTarget(null);
                  setNewPinValue('');
                }}
                className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingPin}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {savingPin && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Simpan PIN
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-safe-modal sm:p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-700">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Hapus Akun Santri?</h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Akun <strong>{confirmDeleteTarget.nama_lengkap}</strong> (Kelas{' '}
                  {confirmDeleteTarget.kelas || '-'} · Kamar {confirmDeleteTarget.kamar || '-'}) beserta seluruh riwayat laporan sholatnya akan dihapus permanen.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setConfirmDeleteTarget(null)}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={handleConfirmDelete}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deletingId && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Hapus Permanen
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </PullToRefresh>
  );
};
