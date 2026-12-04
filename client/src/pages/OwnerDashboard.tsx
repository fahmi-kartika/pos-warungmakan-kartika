import { useEffect, useState, type FormEvent } from "react";
import { LogOut, Printer, Store, RefreshCw } from "lucide-react";
import { api, formatRupiah, formatTimeWIB, todayJakartaDate } from "../lib/api";
import { ReceiptPrint } from "../components/ReceiptPrint";
import type { DashboardSummary, MenuItem, Transaction, User } from "../types";

interface OwnerDashboardProps {
  user: User;
  onLogout: () => void;
  onSwitchToPos: () => void;
}

type DashTab = "summary" | "history" | "menus" | "backdate" | "audit";

export function OwnerDashboard({ user, onLogout, onSwitchToPos }: OwnerDashboardProps) {
  const [tab, setTab] = useState<DashTab>("summary");
  const [date, setDate] = useState(todayJakartaDate());
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [topMenus, setTopMenus] = useState<
    Array<{ itemName: string; totalQty: number; totalRevenue: number }>
  >([]);
  const [history, setHistory] = useState<Transaction[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [searchQ, setSearchQ] = useState("");

  const [menus, setMenus] = useState<MenuItem[]>([]);
  const [onlyNeedsReview, setOnlyNeedsReview] = useState(false);
  const [editingMenu, setEditingMenu] = useState<MenuItem | null>(null);
  const [menuForm, setMenuForm] = useState({ name: "", category: "Makanan", price: "" });

  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: number;
      userName: string;
      action: string;
      entityType: string;
      entityId: string;
      metadata: Record<string, unknown> | null;
      createdAt: string;
    }>
  >([]);
  const [newPin, setNewPin] = useState("");

  const [voidTx, setVoidTx] = useState<Transaction | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [ownerPin, setOwnerPin] = useState("");

  const [bdDateTime, setBdDateTime] = useState("");
  const [bdMethod, setBdMethod] = useState<"CASH" | "QRIS">("CASH");
  const [bdNotes, setBdNotes] = useState("");
  const [bdItems, setBdItems] = useState<
    Array<{ menu_id: number | null; item_name: string; unit_price: number; quantity: number }>
  >([]);
  const [bdSelectedMenuId, setBdSelectedMenuId] = useState("");
  const [bdQty, setBdQty] = useState("1");

  const [receiptToPrint, setReceiptToPrint] = useState<Transaction | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  async function loadSummary() {
    const [s, top] = await Promise.all([
      api<DashboardSummary>(`/api/dashboard/summary?date=${date}`),
      api<{ topMenus: Array<{ itemName: string; totalQty: number; totalRevenue: number }> }>(
        `/api/dashboard/top-menus?from=${date}&to=${date}`
      ),
    ]);
    setSummary(s);
    setTopMenus(top.topMenus);
  }

  async function loadHistory() {
    const params = new URLSearchParams();
    if (date) params.set("date", date);
    if (statusFilter) params.set("status", statusFilter);
    if (searchQ.trim()) params.set("q", searchQ.trim());
    const res = await api<{ transactions: Transaction[] }>(
      `/api/transactions?${params.toString()}`
    );
    setHistory(res.transactions);
  }

  async function loadMenus() {
    const res = await api<{ menus: MenuItem[] }>("/api/menus?includeInactive=true");
    setMenus(res.menus);
  }

  async function loadAudit() {
    const res = await api<{
      logs: Array<{
        id: number;
        userName: string;
        action: string;
        entityType: string;
        entityId: string;
        metadata: Record<string, unknown> | null;
        createdAt: string;
      }>;
    }>("/api/audit-logs");
    setAuditLogs(res.logs);
  }

  useEffect(() => {
    loadSummary().catch((e) => notify(e.message));
  }, [date]);

  useEffect(() => {
    if (tab === "history") loadHistory().catch((e) => notify(e.message));
    if (tab === "menus" || tab === "backdate") loadMenus().catch((e) => notify(e.message));
    if (tab === "audit") loadAudit().catch((e) => notify(e.message));
  }, [tab, date, statusFilter]);

  async function handleVoidSubmit(e: FormEvent) {
    e.preventDefault();
    if (!voidTx) return;
    try {
      await api(`/api/transactions/${voidTx.id}/void`, {
        method: "POST",
        body: JSON.stringify({
          void_reason: voidReason.trim(),
          owner_pin: voidTx.status === "PAID" ? ownerPin.trim() : undefined,
        }),
      });
      setVoidTx(null);
      setVoidReason("");
      setOwnerPin("");
      notify("Transaksi berhasil di-VOID.");
      loadSummary();
      loadHistory();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Gagal membatalkan nota.");
    }
  }

  async function handleSaveMenu(e: FormEvent) {
    e.preventDefault();
    const price = Number(menuForm.price);
    if (!menuForm.name.trim() || !Number.isFinite(price) || price < 0) return;

    try {
      if (editingMenu) {
        await api(`/api/menus/${editingMenu.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: menuForm.name.trim(),
            category: menuForm.category,
            price,
            needs_review: false,
          }),
        });
        notify("Menu diperbarui.");
      } else {
        await api("/api/menus", {
          method: "POST",
          body: JSON.stringify({
            name: menuForm.name.trim(),
            category: menuForm.category,
            price,
          }),
        });
        notify("Menu ditambahkan.");
      }
      setEditingMenu(null);
      setMenuForm({ name: "", category: "Makanan", price: "" });
      loadMenus();
      loadSummary();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Gagal menyimpan menu.");
    }
  }

  async function toggleMenuActive(m: MenuItem) {
    await api(`/api/menus/${m.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_active: !m.isActive }),
    });
    loadMenus();
  }

  async function markMenuReviewed(m: MenuItem) {
    await api(`/api/menus/${m.id}`, {
      method: "PATCH",
      body: JSON.stringify({ needs_review: false }),
    });
    loadMenus();
    loadSummary();
  }

  function addBdItem() {
    const menu = menus.find((m) => String(m.id) === bdSelectedMenuId);
    const qty = Number(bdQty) || 1;
    if (!menu || qty <= 0) return;
    setBdItems((prev) => [
      ...prev,
      { menu_id: menu.id, item_name: menu.name, unit_price: menu.price, quantity: qty },
    ]);
  }

  async function handleCreateBackdate(e: FormEvent) {
    e.preventDefault();
    if (!bdDateTime || !bdNotes.trim() || bdItems.length === 0) {
      notify("Lengkapi tanggal/jam, catatan, dan minimal 1 item.");
      return;
    }
    try {
      const isoWithWib = `${bdDateTime}:00+07:00`;
      await api("/api/transactions/backdate", {
        method: "POST",
        body: JSON.stringify({
          idempotency_key: crypto.randomUUID(),
          transaction_at: isoWithWib,
          payment_method: bdMethod,
          notes: bdNotes.trim(),
          items: bdItems,
        }),
      });
      setBdItems([]);
      setBdNotes("");
      notify("Transaksi backdate berhasil dicatat.");
      loadSummary();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Gagal mencatat backdate.");
    }
  }

  async function handleUpdatePin(e: FormEvent) {
    e.preventDefault();
    try {
      await api("/api/dashboard/owner-pin", {
        method: "POST",
        body: JSON.stringify({ pin: newPin.trim() }),
      });
      setNewPin("");
      notify("PIN Owner berhasil diperbarui.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Gagal memperbarui PIN.");
    }
  }

  const displayedMenus = menus.filter((m) => (!onlyNeedsReview ? true : m.needsReview));

  return (
    <>
      <div className="no-print min-h-screen bg-stone-100 pb-10">
        <header className="bg-white border-b border-stone-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 sticky top-0 z-20">
          <div>
            <h1 className="font-bold text-lg text-stone-900">Dashboard Owner</h1>
            <p className="text-xs text-stone-500">Warung Makan Kartika · {user.name}</p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm bg-white"
            />
            <button
              onClick={loadSummary}
              title="Muat ulang"
              className="p-2 rounded-xl border border-stone-200 hover:bg-stone-100"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={onSwitchToPos}
              className="px-3 py-2 rounded-xl bg-amber-700 text-white text-sm font-semibold flex items-center gap-1.5"
            >
              <Store className="w-4 h-4" /> Kasir
            </button>
            <button
              onClick={onLogout}
              className="p-2 rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-100"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {toast && (
          <div className="fixed bottom-4 right-4 z-50 bg-stone-900 text-white px-4 py-3 rounded-xl shadow-lg text-sm">
            {toast}
          </div>
        )}

        <div className="max-w-6xl mx-auto px-4 pt-4 space-y-4">
          {/* Navigation Tabs */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {(
              [
                ["summary", "Ringkasan"],
                ["history", "Riwayat Nota"],
                [
                  "menus",
                  `Kelola Menu${summary?.needsReviewMenusCount ? ` (${summary.needsReviewMenusCount})` : ""}`,
                ],
                ["backdate", "Input Backdate"],
                ["audit", "Audit & PIN"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap ${
                  tab === key
                    ? "bg-stone-900 text-white"
                    : "bg-white border border-stone-200 text-stone-700"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Summary Cards */}
          {summary && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white rounded-2xl border border-stone-200 p-4">
                <div className="text-xs text-stone-500">Total Omzet ({summary.paidCount} nota)</div>
                <div className="text-xl sm:text-2xl font-bold text-stone-900 mt-1">
                  {formatRupiah(summary.totalOmzet)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-stone-200 p-4">
                <div className="text-xs text-stone-500">Tunai vs QRIS</div>
                <div className="text-sm font-semibold text-emerald-700 mt-1">
                  Tunai: {formatRupiah(summary.cashOmzet)}
                </div>
                <div className="text-sm font-semibold text-blue-700">
                  QRIS: {formatRupiah(summary.qrisOmzet)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-stone-200 p-4">
                <div className="text-xs text-stone-500">
                  Tagihan Aktif ({summary.openBillsCount})
                </div>
                <div className="text-xl font-bold text-amber-700 mt-1">
                  {formatRupiah(summary.openBillsTotal)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-stone-200 p-4">
                <div className="text-xs text-stone-500">Nota Batal / Void ({summary.voidCount})</div>
                <div className="text-xl font-bold text-red-600 mt-1">
                  {formatRupiah(summary.voidTotal)}
                </div>
              </div>
            </div>
          )}

          {tab === "summary" && summary && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white rounded-2xl border border-stone-200 p-4">
                <h2 className="font-bold text-stone-900 mb-3">Ringkasan Shift Terakhir</h2>
                {summary.shift ? (
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-stone-500">Kasir</span>
                      <span className="font-medium">{summary.shift.cashierName}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">Status</span>
                      <span className="font-semibold">{summary.shift.status}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">Kas Awal</span>
                      <span>{formatRupiah(summary.shift.openingCash)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">Ekspektasi Kas Laci</span>
                      <span className="font-semibold">
                        {formatRupiah(summary.shift.closingCashExpected ?? 0)}
                      </span>
                    </div>
                    {summary.shift.closingCashActual !== null &&
                      summary.shift.closingCashActual !== undefined && (
                        <div className="flex justify-between">
                          <span className="text-stone-500">Uang Fisik / Selisih</span>
                          <span className="font-semibold">
                            {formatRupiah(summary.shift.closingCashActual)} (Selisih:{" "}
                            {formatRupiah(summary.shift.difference ?? 0)})
                          </span>
                        </div>
                      )}
                  </div>
                ) : (
                  <p className="text-sm text-stone-500">Belum ada shift tercatat.</p>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-stone-200 p-4">
                <h2 className="font-bold text-stone-900 mb-3">Menu Paling Laku</h2>
                {topMenus.length === 0 ? (
                  <p className="text-sm text-stone-500">Belum ada penjualan pada tanggal ini.</p>
                ) : (
                  <div className="space-y-2 text-sm">
                    {topMenus.map((m, i) => (
                      <div
                        key={m.itemName}
                        className="flex items-center justify-between border-b border-stone-100 pb-1.5"
                      >
                        <span>
                          {i + 1}. {m.itemName}
                        </span>
                        <span className="font-semibold">
                          {m.totalQty} porsi · {formatRupiah(m.totalRevenue)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "history" && (
            <div className="bg-white rounded-2xl border border-stone-200 p-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Cari no nota / meja / catatan..."
                  className="flex-1 min-w-[180px] rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
                >
                  <option value="">Semua Status</option>
                  <option value="PAID">PAID</option>
                  <option value="OPEN">OPEN</option>
                  <option value="VOID">VOID</option>
                </select>
                <button
                  onClick={loadHistory}
                  className="px-4 py-2 rounded-xl bg-stone-900 text-white text-sm font-semibold"
                >
                  Cari
                </button>
              </div>

              <div className="space-y-2">
                {history.map((tx) => (
                  <div
                    key={tx.id}
                    className="rounded-xl border border-stone-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm">
                          {tx.receiptNumber || tx.customerLabel || "Open Bill"}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                            tx.status === "PAID"
                              ? "bg-emerald-100 text-emerald-800"
                              : tx.status === "OPEN"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-red-100 text-red-700"
                          }`}
                        >
                          {tx.status}
                        </span>
                        {tx.isBackdated && (
                          <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-xs font-semibold">
                            Backdate
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-stone-500 mt-0.5">
                        {formatTimeWIB(tx.transactionAt)} ·{" "}
                        {tx.items.map((i) => `${i.quantity}x ${i.itemName}`).join(", ")}
                      </div>
                      {tx.notes && <div className="text-xs text-stone-600 mt-0.5">Ket: {tx.notes}</div>}
                      {tx.voidReason && (
                        <div className="text-xs text-red-600 mt-0.5">Alasan Void: {tx.voidReason}</div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center">
                      <span className="font-bold text-stone-900">
                        {formatRupiah(tx.totalAmount)}
                      </span>
                      {tx.status === "PAID" && (
                        <button
                          onClick={() => {
                            setReceiptToPrint(tx);
                            setTimeout(() => window.print(), 150);
                          }}
                          className="p-2 rounded-lg border border-stone-200 hover:bg-stone-100"
                          title="Cetak Ulang Struk"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                      )}
                      {tx.status !== "VOID" && (
                        <button
                          onClick={() => setVoidTx(tx)}
                          className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 text-xs font-semibold"
                        >
                          Void
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "menus" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <form
                onSubmit={handleSaveMenu}
                className="bg-white rounded-2xl border border-stone-200 p-4 space-y-3 h-fit"
              >
                <h2 className="font-bold text-stone-900">
                  {editingMenu ? `Edit: ${editingMenu.name}` : "Tambah Menu Baru"}
                </h2>
                <input
                  type="text"
                  required
                  placeholder="Nama menu"
                  value={menuForm.name}
                  onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  required
                  min={0}
                  placeholder="Harga (Rp)"
                  value={menuForm.price}
                  onChange={(e) => setMenuForm({ ...menuForm, price: e.target.value })}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
                <select
                  value={menuForm.category}
                  onChange={(e) => setMenuForm({ ...menuForm, category: e.target.value })}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                >
                  <option value="Makanan">Makanan</option>
                  <option value="Minuman">Minuman</option>
                  <option value="Lauk/Tambahan">Lauk/Tambahan</option>
                </select>
                <div className="flex gap-2">
                  {editingMenu && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMenu(null);
                        setMenuForm({ name: "", category: "Makanan", price: "" });
                      }}
                      className="flex-1 py-2 rounded-xl border border-stone-300 text-sm"
                    >
                      Batal
                    </button>
                  )}
                  <button
                    type="submit"
                    className="flex-1 py-2 rounded-xl bg-amber-700 text-white font-semibold text-sm"
                  >
                    Simpan
                  </button>
                </div>
              </form>

              <div className="lg:col-span-2 bg-white rounded-2xl border border-stone-200 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-bold text-stone-900">Daftar Menu</h2>
                  <label className="flex items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={onlyNeedsReview}
                      onChange={(e) => setOnlyNeedsReview(e.target.checked)}
                    />
                    Perlu Dirapikan Saja
                  </label>
                </div>
                <div className="space-y-2">
                  {displayedMenus.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 border border-stone-200 rounded-xl p-3"
                    >
                      <div>
                        <div className="font-semibold text-sm flex items-center gap-2">
                          <span className={!m.isActive ? "line-through text-stone-400" : ""}>
                            {m.name}
                          </span>
                          {m.needsReview && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
                              Buatan Kasir
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-stone-500">
                          {m.category} · {formatRupiah(m.price)}
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        {m.needsReview && (
                          <button
                            onClick={() => markMenuReviewed(m)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-semibold"
                          >
                            Acc
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setEditingMenu(m);
                            setMenuForm({
                              name: m.name,
                              category: m.category,
                              price: String(m.price),
                            });
                          }}
                          className="px-2.5 py-1 rounded-lg border border-stone-300 text-xs font-medium"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => toggleMenuActive(m)}
                          className="px-2.5 py-1 rounded-lg border border-stone-300 text-xs font-medium"
                        >
                          {m.isActive ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "backdate" && (
            <form
              onSubmit={handleCreateBackdate}
              className="bg-white rounded-2xl border border-stone-200 p-4 max-w-xl space-y-3"
            >
              <h2 className="font-bold text-stone-900">Input Transaksi Manual (Backdate)</h2>
              <p className="text-xs text-stone-500">
                Khusus susulan catatan manual lintas hari (misal mati lampu kemarin).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Tanggal & Jam (WIB)</label>
                  <input
                    type="datetime-local"
                    required
                    value={bdDateTime}
                    onChange={(e) => setBdDateTime(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Metode Pembayaran</label>
                  <select
                    value={bdMethod}
                    onChange={(e) => setBdMethod(e.target.value as "CASH" | "QRIS")}
                    className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  >
                    <option value="CASH">Tunai</option>
                    <option value="QRIS">QRIS</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Catatan Wajib</label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Rekap manual mati lampu kemarin siang"
                  value={bdNotes}
                  onChange={(e) => setBdNotes(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex gap-2">
                <select
                  value={bdSelectedMenuId}
                  onChange={(e) => setBdSelectedMenuId(e.target.value)}
                  className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm"
                >
                  <option value="">-- Pilih Menu --</option>
                  {menus
                    .filter((m) => m.isActive)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({formatRupiah(m.price)})
                      </option>
                    ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={bdQty}
                  onChange={(e) => setBdQty(e.target.value)}
                  className="w-16 rounded-xl border border-stone-300 px-2 py-2 text-sm text-center"
                />
                <button
                  type="button"
                  onClick={addBdItem}
                  className="px-3 py-2 rounded-xl bg-stone-900 text-white text-sm font-semibold"
                >
                  + Item
                </button>
              </div>

              {bdItems.length > 0 && (
                <div className="rounded-xl bg-stone-50 border border-stone-200 p-3 space-y-1 text-sm">
                  {bdItems.map((it, idx) => (
                    <div key={idx} className="flex justify-between">
                      <span>
                        {it.quantity}x {it.item_name}
                      </span>
                      <span>{formatRupiah(it.unit_price * it.quantity)}</span>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-amber-700 text-white font-semibold text-sm"
              >
                Simpan Transaksi Backdate
              </button>
            </form>
          )}

          {tab === "audit" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <form
                onSubmit={handleUpdatePin}
                className="bg-white rounded-2xl border border-stone-200 p-4 space-y-3 h-fit"
              >
                <h2 className="font-bold text-stone-900">Atur PIN Owner</h2>
                <p className="text-xs text-stone-500">
                  Digunakan kasir saat membatalkan nota yang sudah lunas (Void).
                </p>
                <input
                  type="password"
                  required
                  pattern="\d{4,8}"
                  placeholder="PIN baru (4-8 digit angka)"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-stone-900 text-white text-sm font-semibold"
                >
                  Simpan PIN
                </button>
              </form>

              <div className="lg:col-span-2 bg-white rounded-2xl border border-stone-200 p-4 space-y-2">
                <h2 className="font-bold text-stone-900 mb-2">Audit Log Aktivitas Sensitif</h2>
                {auditLogs.map((log) => (
                  <div key={log.id} className="border-b border-stone-100 pb-2 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span>
                        {log.action} · {log.userName}
                      </span>
                      <span className="text-stone-500">{formatTimeWIB(log.createdAt)}</span>
                    </div>
                    {log.metadata && (
                      <div className="text-stone-600 mt-0.5 break-all">
                        {JSON.stringify(log.metadata)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Void Modal with PIN for PAID */}
      {voidTx && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleVoidSubmit}
            className="w-full max-w-sm bg-white rounded-2xl p-5 space-y-3"
          >
            <h3 className="font-bold text-lg text-red-700">
              Void Nota {voidTx.receiptNumber || voidTx.customerLabel}
            </h3>
            <input
              type="text"
              required
              placeholder="Alasan pembatalan"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            {voidTx.status === "PAID" && (
              <input
                type="password"
                required
                placeholder="Masukkan PIN Owner"
                value={ownerPin}
                onChange={(e) => setOwnerPin(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setVoidTx(null)}
                className="flex-1 py-2.5 rounded-xl border border-stone-300"
              >
                Batal
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-red-600 text-white font-semibold"
              >
                Void Nota
              </button>
            </div>
          </form>
        </div>
      )}

      <ReceiptPrint transaction={receiptToPrint} cashierName={user.name} />
    </>
  );
}
