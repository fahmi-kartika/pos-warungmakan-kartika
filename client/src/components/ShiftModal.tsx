import { useState, type FormEvent } from "react";
import { ApiError, api, formatRupiah } from "../lib/api";
import type { Shift } from "../types";

interface OpenShiftModalProps {
  onOpened: (shift: Shift) => void;
}

export function OpenShiftModal({ onOpened }: OpenShiftModalProps) {
  const [openingCash, setOpeningCash] = useState("200000");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await api<{ shift: Shift }>("/api/shifts/open", {
        method: "POST",
        body: JSON.stringify({ opening_cash: Number(openingCash) || 0 }),
      });
      onOpened(res.shift);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuka shift.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-6">
        <h2 className="text-xl font-bold text-stone-900">Buka Warung (Shift Baru)</h2>
        <p className="text-sm text-stone-600 mt-1">
          Masukkan nominal uang modal / receh awal di laci kasir sebelum mulai berjualan.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">
              Kas Awal (Rp)
            </label>
            <input
              type="number"
              min={0}
              required
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-4 py-3 text-lg font-semibold focus:border-amber-600 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-semibold py-3.5 text-base disabled:opacity-50"
          >
            {loading ? "Membuka..." : "Buka Shift Sekarang"}
          </button>
        </form>
      </div>
    </div>
  );
}

interface CloseShiftModalProps {
  shift: Shift;
  onClose: () => void;
  onClosed: () => void;
}

export function CloseShiftModal({ shift, onClose, onClosed }: CloseShiftModalProps) {
  const [actualCash, setActualCash] = useState("");
  const [openBillsWarn, setOpenBillsWarn] = useState<number | null>(null);
  const [summary, setSummary] = useState<{
    openingCash: number;
    cashSales: number;
    closingCashExpected: number;
    closingCashActual: number;
    difference: number;
  } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submitClose(force = false) {
    setError("");
    setLoading(true);
    try {
      const res = await api<{
        summary: {
          openingCash: number;
          cashSales: number;
          closingCashExpected: number;
          closingCashActual: number;
          difference: number;
        };
      }>(`/api/shifts/${shift.id}/close`, {
        method: "POST",
        body: JSON.stringify({
          closing_cash_actual: Number(actualCash) || 0,
          force,
        }),
      });
      setSummary(res.summary);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const data = err.data as { openBillsCount?: number };
        setOpenBillsWarn(data.openBillsCount ?? 1);
      } else {
        setError(err instanceof Error ? err.message : "Gagal menutup shift.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-6">
        <h2 className="text-xl font-bold text-stone-900">Tutup Warung (Akhir Shift)</h2>

        {summary ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl bg-stone-50 border border-stone-200 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-stone-600">Kas Awal</span>
                <span className="font-medium">{formatRupiah(summary.openingCash)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-600">Penjualan Tunai</span>
                <span className="font-medium">{formatRupiah(summary.cashSales)}</span>
              </div>
              <div className="flex justify-between border-t border-stone-200 pt-2">
                <span className="font-semibold">Ekspektasi Kas Laci</span>
                <span className="font-bold">{formatRupiah(summary.closingCashExpected)}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-semibold">Uang Fisik di Laci</span>
                <span className="font-bold">{formatRupiah(summary.closingCashActual)}</span>
              </div>
              <div className="flex justify-between border-t border-stone-200 pt-2">
                <span className="font-semibold">Selisih Kas</span>
                <span
                  className={`font-bold ${
                    summary.difference === 0
                      ? "text-emerald-700"
                      : summary.difference > 0
                        ? "text-blue-700"
                        : "text-red-700"
                  }`}
                >
                  {formatRupiah(summary.difference)}
                </span>
              </div>
            </div>
            <button
              onClick={onClosed}
              className="w-full rounded-xl bg-amber-700 text-white font-semibold py-3"
            >
              Selesai
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitClose(false);
            }}
            className="mt-4 space-y-4"
          >
            {error && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            {openBillsWarn !== null && (
              <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 text-sm text-amber-900 space-y-2">
                <p className="font-semibold">
                  Perhatian: Masih ada {openBillsWarn} tagihan aktif (Open Bill) yang belum lunas!
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 rounded-lg border border-amber-400 bg-white px-3 py-2 font-medium"
                  >
                    Cek Tagihan Dulu
                  </button>
                  <button
                    type="button"
                    onClick={() => submitClose(true)}
                    className="flex-1 rounded-lg bg-red-600 text-white px-3 py-2 font-medium"
                  >
                    Tetap Tutup Shift
                  </button>
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">
                Jumlah Uang Fisik di Laci (Rp)
              </label>
              <input
                type="number"
                min={0}
                required
                value={actualCash}
                onChange={(e) => setActualCash(e.target.value)}
                placeholder="Hitung total uang tunai di laci"
                className="w-full rounded-xl border border-stone-300 px-4 py-3 text-lg font-semibold focus:border-amber-600 focus:outline-none"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-xl border border-stone-300 py-3 font-medium text-stone-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 rounded-xl bg-amber-700 text-white font-semibold py-3 disabled:opacity-50"
              >
                {loading ? "Menyimpan..." : "Tutup Shift"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
