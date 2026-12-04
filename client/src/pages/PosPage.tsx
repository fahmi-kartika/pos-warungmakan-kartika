import { useEffect, useMemo, useState } from "react";
import {
  LogOut,
  Plus,
  Receipt,
  Search,
  Trash2,
  LayoutDashboard,
  Clock,
  X,
} from "lucide-react";
import { api, formatRupiah, formatTimeWIB } from "../lib/api";
import { OpenShiftModal, CloseShiftModal } from "../components/ShiftModal";
import { ReceiptPrint } from "../components/ReceiptPrint";
import type { CartItem, MenuItem, Shift, Transaction, User } from "../types";

interface PosPageProps {
  user: User;
  onLogout: () => void;
  onOpenDashboard?: () => void;
}

const CATEGORIES = ["Semua", "Makanan", "Minuman", "Lauk/Tambahan"];

export function PosPage({ user, onLogout, onOpenDashboard }: PosPageProps) {
  const [shift, setShift] = useState<Shift | null>(null);
  const [shiftLoaded, setShiftLoaded] = useState(false);
  const [showCloseShift, setShowCloseShift] = useState(false);

  const [tab, setTab] = useState<"pos" | "open_bills">("pos");
  const [menus, setMenus] = useState<MenuItem[]>([]);
  const [openBills, setOpenBills] = useState<Transaction[]>([]);
  const [category, setCategory] = useState("Semua");
  const [search, setSearch] = useState("");

  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [customerLabel, setCustomerLabel] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [toast, setToast] = useState<{ type: "ok" | "err"; msg: string } | null>(null);

  const [showPayModal, setShowPayModal] = useState(false);
  const [payMethod, setPayMethod] = useState<"CASH" | "QRIS">("CASH");
  const [cashReceived, setCashReceived] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [showSaveBillModal, setShowSaveBillModal] = useState(false);
  const [billLabelInput, setBillLabelInput] = useState("");

  const [showNewMenuModal, setShowNewMenuModal] = useState(false);
  const [newMenuName, setNewMenuName] = useState("");
  const [newMenuPrice, setNewMenuPrice] = useState("");
  const [newMenuCat, setNewMenuCat] = useState("Makanan");

  const [showCustomItemModal, setShowCustomItemModal] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");

  const [voidTarget, setVoidTarget] = useState<Transaction | null>(null);
  const [voidReason, setVoidReason] = useState("");

  const [receiptToPrint, setReceiptToPrint] = useState<Transaction | null>(null);

  function notify(type: "ok" | "err", msg: string) {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 3500);
  }

  async function loadInitial() {
    try {
      const [shiftRes, menuRes, openRes] = await Promise.all([
        api<{ shift: Shift | null }>("/api/shifts/active"),
        api<{ menus: MenuItem[] }>("/api/menus"),
        api<{ transactions: Transaction[] }>("/api/transactions/open"),
      ]);
      setShift(shiftRes.shift);
      setMenus(menuRes.menus);
      setOpenBills(openRes.transactions);
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Gagal memuat data.");
    } finally {
      setShiftLoaded(true);
    }
  }

  useEffect(() => {
    loadInitial();
  }, []);

  const filteredMenus = useMemo(() => {
    return menus.filter((m) => {
      if (category !== "Semua" && m.category !== category) return false;
      if (search && !m.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [menus, category, search]);

  const cartTotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.unit_price * item.quantity, 0),
    [cart]
  );

  function addMenuToCart(menu: MenuItem) {
    setCart((prev) => {
      const idx = prev.findIndex(
        (i) => i.menu_id === menu.id && i.unit_price === menu.price
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          menu_id: menu.id,
          item_name: menu.name,
          unit_price: menu.price,
          quantity: 1,
        },
      ];
    });
  }

  function updateQty(idx: number, delta: number) {
    setCart((prev) => {
      const next = [...prev];
      const target = next[idx];
      if (!target) return prev;
      const newQty = target.quantity + delta;
      if (newQty <= 0) {
        next.splice(idx, 1);
      } else {
        next[idx] = { ...target, quantity: newQty };
      }
      return next;
    });
  }

  function clearCart() {
    setCart([]);
    setEditingBillId(null);
    setCustomerLabel("");
  }

  function openBillInPos(bill: Transaction) {
    setEditingBillId(bill.id);
    setCustomerLabel(bill.customerLabel || "Tanpa Nama");
    setCart(
      bill.items.map((i) => ({
        menu_id: i.menuId,
        item_name: i.itemName,
        unit_price: i.unitPrice,
        quantity: i.quantity,
      }))
    );
    setTab("pos");
  }

  async function refreshOpenBills() {
    const res = await api<{ transactions: Transaction[] }>("/api/transactions/open");
    setOpenBills(res.transactions);
  }

  async function handleSaveOpenBill() {
    if (cart.length === 0) return;
    setSubmitting(true);
    try {
      if (editingBillId) {
        await api(`/api/transactions/${editingBillId}/items`, {
          method: "PATCH",
          body: JSON.stringify({
            customer_label: customerLabel,
            items: cart,
          }),
        });
        notify("ok", `Tagihan "${customerLabel}" diperbarui.`);
      } else {
        const label = billLabelInput.trim() || "Pelanggan";
        await api("/api/transactions", {
          method: "POST",
          body: JSON.stringify({
            idempotency_key: crypto.randomUUID(),
            customer_label: label,
            status: "OPEN",
            items: cart,
          }),
        });
        notify("ok", `Tagihan "${label}" disimpan.`);
      }
      setShowSaveBillModal(false);
      setBillLabelInput("");
      clearCart();
      await refreshOpenBills();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Gagal menyimpan tagihan.");
    } finally {
      setSubmitting(false);
    }
  }

  function openPaymentModal() {
    if (cart.length === 0) return;
    setPayMethod("CASH");
    setCashReceived(String(cartTotal));
    setPayNotes("");
    setShowPayModal(true);
  }

  async function handleCompletePayment() {
    if (submitting) return;
    const paidAmount = payMethod === "CASH" ? Number(cashReceived) || 0 : cartTotal;
    if (payMethod === "CASH" && paidAmount < cartTotal) {
      notify("err", "Uang diterima kurang dari total tagihan.");
      return;
    }

    setSubmitting(true);
    try {
      let result: { transaction: Transaction };
      if (editingBillId) {
        await api(`/api/transactions/${editingBillId}/items`, {
          method: "PATCH",
          body: JSON.stringify({ items: cart }),
        });
        result = await api<{ transaction: Transaction }>(
          `/api/transactions/${editingBillId}/pay`,
          {
            method: "POST",
            body: JSON.stringify({
              payment_method: payMethod,
              amount_paid: paidAmount,
              notes: payNotes.trim() || null,
            }),
          }
        );
      } else {
        result = await api<{ transaction: Transaction }>("/api/transactions", {
          method: "POST",
          body: JSON.stringify({
            idempotency_key: crypto.randomUUID(),
            customer_label: customerLabel || null,
            status: "PAID",
            payment_method: payMethod,
            amount_paid: paidAmount,
            notes: payNotes.trim() || null,
            items: cart,
          }),
        });
      }

      setShowPayModal(false);
      clearCart();
      await refreshOpenBills();
      notify("ok", `Nota ${result.transaction.receiptNumber} lunas!`);

      setReceiptToPrint(result.transaction);
      setTimeout(() => window.print(), 150);
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Pembayaran gagal.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateQuickMenu() {
    const price = Number(newMenuPrice);
    if (!newMenuName.trim() || !Number.isFinite(price) || price < 0) return;
    setSubmitting(true);
    try {
      const res = await api<{ menu: MenuItem }>("/api/menus", {
        method: "POST",
        body: JSON.stringify({
          name: newMenuName.trim(),
          category: newMenuCat,
          price,
        }),
      });
      setMenus((prev) => [...prev, res.menu]);
      addMenuToCart(res.menu);
      setShowNewMenuModal(false);
      setNewMenuName("");
      setNewMenuPrice("");
      notify("ok", `Menu "${res.menu.name}" ditambahkan.`);
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Gagal menambah menu.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleAddCustomItem() {
    const price = Number(customPrice);
    if (!customName.trim() || !Number.isFinite(price) || price < 0) return;
    setCart((prev) => [
      ...prev,
      {
        menu_id: null,
        item_name: customName.trim(),
        unit_price: price,
        quantity: 1,
      },
    ]);
    setShowCustomItemModal(false);
    setCustomName("");
    setCustomPrice("");
  }

  async function handleVoidOpenBill() {
    if (!voidTarget || !voidReason.trim()) return;
    setSubmitting(true);
    try {
      await api(`/api/transactions/${voidTarget.id}/void`, {
        method: "POST",
        body: JSON.stringify({ void_reason: voidReason.trim() }),
      });
      if (editingBillId === voidTarget.id) clearCart();
      setVoidTarget(null);
      setVoidReason("");
      await refreshOpenBills();
      notify("ok", "Tagihan dibatalkan.");
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Gagal membatalkan tagihan.");
    } finally {
      setSubmitting(false);
    }
  }

  const changeAmount =
    payMethod === "CASH" ? Math.max(0, (Number(cashReceived) || 0) - cartTotal) : 0;

  return (
    <>
      <div className="no-print h-screen flex flex-col bg-stone-100 overflow-hidden">
        {/* Top Bar */}
        <header className="bg-white border-b border-stone-200 px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="font-bold text-amber-800 text-lg hidden sm:inline">
              Warung Kartika
            </span>
            <button
              onClick={() => setTab("pos")}
              className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition ${
                tab === "pos"
                  ? "bg-amber-700 text-white"
                  : "bg-stone-100 text-stone-700 hover:bg-stone-200"
              }`}
            >
              Kasir
            </button>
            <button
              onClick={() => {
                refreshOpenBills();
                setTab("open_bills");
              }}
              className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-1.5 ${
                tab === "open_bills"
                  ? "bg-amber-700 text-white"
                  : "bg-stone-100 text-stone-700 hover:bg-stone-200"
              }`}
            >
              <Clock className="w-4 h-4" />
              Tagihan Aktif ({openBills.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            {shift && (
              <button
                onClick={() => setShowCloseShift(true)}
                className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm font-medium hover:bg-emerald-100"
              >
                Shift: {shift.cashierName} · Tutup
              </button>
            )}
            {onOpenDashboard && (
              <button
                onClick={onOpenDashboard}
                className="px-3 py-2 rounded-xl bg-stone-800 text-white text-xs sm:text-sm font-medium flex items-center gap-1.5"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span className="hidden sm:inline">Dashboard</span>
              </button>
            )}
            <button
              onClick={onLogout}
              title="Keluar"
              className="p-2 rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-100"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {toast && (
          <div
            className={`fixed top-16 right-4 z-50 px-4 py-3 rounded-xl shadow-lg text-sm font-medium ${
              toast.type === "ok"
                ? "bg-emerald-700 text-white"
                : "bg-red-600 text-white"
            }`}
          >
            {toast.msg}
          </div>
        )}

        {tab === "open_bills" ? (
          <main className="flex-1 overflow-y-auto p-4">
            <h2 className="text-lg font-bold text-stone-800 mb-3">
              Daftar Tagihan Aktif (Open Bill)
            </h2>
            {openBills.length === 0 ? (
              <div className="bg-white rounded-2xl border border-stone-200 p-8 text-center text-stone-500">
                Belum ada tagihan terbuka saat ini.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {openBills.map((bill) => (
                  <div
                    key={bill.id}
                    className="bg-white rounded-2xl border border-stone-200 p-4 flex flex-col justify-between shadow-sm"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-lg text-stone-900">
                            {bill.customerLabel || "Pelanggan"}
                          </div>
                          <div className="text-xs text-stone-500">
                            {formatTimeWIB(bill.transactionAt)}
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-semibold">
                          OPEN
                        </span>
                      </div>
                      <ul className="mt-3 space-y-1 text-sm text-stone-700 border-t border-stone-100 pt-2">
                        {bill.items.map((item) => (
                          <li key={item.id} className="flex justify-between">
                            <span>
                              {item.quantity}x {item.itemName}
                            </span>
                            <span>{formatRupiah(item.subtotal)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-4 pt-3 border-t border-stone-200">
                      <div className="flex justify-between items-center mb-3">
                        <span className="text-sm text-stone-600">Total Sementara</span>
                        <span className="font-bold text-lg text-stone-900">
                          {formatRupiah(bill.totalAmount)}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => setVoidTarget(bill)}
                          className="px-3 py-2.5 rounded-xl border border-red-200 text-red-600 text-sm font-medium hover:bg-red-50"
                        >
                          Batal
                        </button>
                        <button
                          onClick={() => openBillInPos(bill)}
                          className="flex-1 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-semibold"
                        >
                          Buka / Tambah / Bayar
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </main>
        ) : (
          <main className="flex-1 flex flex-col md:flex-row overflow-hidden">
            {/* Left: Menu Grid */}
            <section className="md:w-[65%] flex flex-col p-3 sm:p-4 overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari menu..."
                    className="w-full rounded-xl bg-white border border-stone-300 pl-10 pr-3 py-2.5 text-sm focus:border-amber-600 focus:outline-none"
                  />
                </div>
                <button
                  onClick={() => setShowNewMenuModal(true)}
                  className="px-3 py-2.5 rounded-xl bg-white border border-stone-300 text-stone-800 text-sm font-semibold flex items-center gap-1 hover:bg-stone-50"
                >
                  <Plus className="w-4 h-4" /> Menu Baru
                </button>
                <button
                  onClick={() => setShowCustomItemModal(true)}
                  className="px-3 py-2.5 rounded-xl bg-white border border-stone-300 text-stone-800 text-sm font-semibold flex items-center gap-1 hover:bg-stone-50"
                >
                  <Plus className="w-4 h-4" /> Custom
                </button>
              </div>

              <div className="flex gap-2 overflow-x-auto pb-2 shrink-0">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setCategory(cat)}
                    className={`px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition ${
                      category === cat
                        ? "bg-stone-900 text-white"
                        : "bg-white border border-stone-200 text-stone-700"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto pt-2">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {filteredMenus.map((menu) => (
                    <button
                      key={menu.id}
                      onClick={() => addMenuToCart(menu)}
                      className="bg-white hover:bg-amber-50 active:scale-[0.98] border border-stone-200 rounded-2xl p-3.5 text-left transition shadow-sm flex flex-col justify-between min-h-[96px]"
                    >
                      <div className="font-semibold text-stone-900 text-sm sm:text-base leading-snug">
                        {menu.name}
                      </div>
                      <div className="text-amber-800 font-bold text-sm mt-2">
                        {formatRupiah(menu.price)}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Right: Cart / Open Bill */}
            <aside className="md:w-[35%] bg-white border-t md:border-t-0 md:border-l border-stone-200 flex flex-col max-h-[45vh] md:max-h-none">
              <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                    {editingBillId ? `TAGIHAN: ${customerLabel}` : "PESANAN BARU"}
                  </div>
                </div>
                {cart.length > 0 && (
                  <button
                    onClick={clearCart}
                    className="text-xs text-red-600 font-medium flex items-center gap-1 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Kosongkan
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {cart.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-stone-400 text-sm py-8">
                    Ketuk menu di kiri untuk mulai mencatat
                  </div>
                ) : (
                  cart.map((item, idx) => (
                    <div
                      key={`${item.menu_id ?? "c"}-${item.item_name}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-xl bg-stone-50 border border-stone-200 p-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-sm text-stone-900 truncate">
                          {item.item_name}
                        </div>
                        <div className="text-xs text-stone-500">
                          {formatRupiah(item.unit_price)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => updateQty(idx, -1)}
                          className="w-8 h-8 rounded-lg bg-white border border-stone-300 font-bold text-stone-700"
                        >
                          -
                        </button>
                        <span className="w-6 text-center font-semibold text-sm">
                          {item.quantity}
                        </span>
                        <button
                          onClick={() => updateQty(idx, 1)}
                          className="w-8 h-8 rounded-lg bg-white border border-stone-300 font-bold text-stone-700"
                        >
                          +
                        </button>
                      </div>
                      <div className="w-20 text-right font-bold text-sm text-stone-900">
                        {formatRupiah(item.unit_price * item.quantity)}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="p-4 border-t border-stone-200 bg-stone-50 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-stone-600">TOTAL</span>
                  <span className="text-2xl font-extrabold text-stone-900">
                    {formatRupiah(cartTotal)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    disabled={cart.length === 0 || submitting}
                    onClick={() => {
                      if (editingBillId) {
                        handleSaveOpenBill();
                      } else {
                        setShowSaveBillModal(true);
                      }
                    }}
                    className="py-3.5 rounded-xl border-2 border-amber-700 text-amber-800 font-bold text-sm hover:bg-amber-50 disabled:opacity-40"
                  >
                    {editingBillId ? "Simpan Perubahan" : "Simpan Tagihan"}
                  </button>
                  <button
                    disabled={cart.length === 0 || submitting}
                    onClick={openPaymentModal}
                    className="py-3.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold text-sm flex items-center justify-center gap-1.5 disabled:opacity-40"
                  >
                    <Receipt className="w-4 h-4" /> Bayar
                  </button>
                </div>
              </div>
            </aside>
          </main>
        )}
      </div>

      {/* Shift Modals */}
      {shiftLoaded && !shift && <OpenShiftModal onOpened={(s) => setShift(s)} />}
      {showCloseShift && shift && (
        <CloseShiftModal
          shift={shift}
          onClose={() => setShowCloseShift(false)}
          onClosed={() => {
            setShowCloseShift(false);
            setShift(null);
          }}
        />
      )}

      {/* Save Open Bill Modal */}
      {showSaveBillModal && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl p-5 space-y-4">
            <h3 className="font-bold text-lg">Simpan Tagihan (Open Bill)</h3>
            <input
              type="text"
              autoFocus
              value={billLabelInput}
              onChange={(e) => setBillLabelInput(e.target.value)}
              placeholder="Contoh: Meja 4 atau Mas Baju Biru"
              className="w-full rounded-xl border border-stone-300 px-4 py-3 text-base focus:border-amber-600 focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                onClick={() => setShowSaveBillModal(false)}
                className="flex-1 py-3 rounded-xl border border-stone-300 font-medium"
              >
                Batal
              </button>
              <button
                disabled={submitting}
                onClick={handleSaveOpenBill}
                className="flex-1 py-3 rounded-xl bg-amber-700 text-white font-semibold"
              >
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {showPayModal && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-lg">
                Pembayaran {customerLabel ? `— ${customerLabel}` : ""}
              </h3>
              <button onClick={() => setShowPayModal(false)}>
                <X className="w-5 h-5 text-stone-500" />
              </button>
            </div>

            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex justify-between items-center">
              <span className="text-sm font-medium text-amber-900">Total Tagihan</span>
              <span className="text-2xl font-bold text-amber-900">
                {formatRupiah(cartTotal)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(["CASH", "QRIS"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setPayMethod(m)}
                  className={`py-3 rounded-xl font-bold text-sm border-2 ${
                    payMethod === m
                      ? "border-amber-700 bg-amber-50 text-amber-900"
                      : "border-stone-200 text-stone-600"
                  }`}
                >
                  {m === "CASH" ? "Tunai" : "QRIS / Transfer"}
                </button>
              ))}
            </div>

            {payMethod === "CASH" && (
              <div className="space-y-2">
                <label className="block text-sm font-medium text-stone-700">
                  Uang Diterima (Rp)
                </label>
                <input
                  type="number"
                  value={cashReceived}
                  onChange={(e) => setCashReceived(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-4 py-3 text-lg font-bold"
                />
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { label: "Pas", val: cartTotal },
                    { label: "20rb", val: 20000 },
                    { label: "50rb", val: 50000 },
                    { label: "100rb", val: 100000 },
                  ].map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => setCashReceived(String(q.val))}
                      className="py-2 rounded-lg bg-stone-100 hover:bg-stone-200 text-xs font-semibold"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <div className="flex justify-between text-sm pt-1">
                  <span className="text-stone-600">Kembalian</span>
                  <span className="font-bold text-emerald-700 text-base">
                    {formatRupiah(changeAmount)}
                  </span>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">
                Catatan (opsional, mis. susulan mati lampu)
              </label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Catatan singkat..."
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                onClick={() => setShowPayModal(false)}
                className="flex-1 py-3 rounded-xl border border-stone-300 font-medium"
              >
                Batal
              </button>
              <button
                disabled={submitting}
                onClick={handleCompletePayment}
                className="flex-1 py-3 rounded-xl bg-amber-700 text-white font-bold disabled:opacity-50"
              >
                {submitting ? "Menyimpan..." : "Selesai & Cetak Struk"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick New Menu Modal */}
      {showNewMenuModal && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-lg">Tambah Menu Baru</h3>
            <input
              type="text"
              placeholder="Nama menu"
              value={newMenuName}
              onChange={(e) => setNewMenuName(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
            />
            <input
              type="number"
              placeholder="Harga (Rp)"
              value={newMenuPrice}
              onChange={(e) => setNewMenuPrice(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
            />
            <select
              value={newMenuCat}
              onChange={(e) => setNewMenuCat(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
            >
              <option value="Makanan">Makanan</option>
              <option value="Minuman">Minuman</option>
              <option value="Lauk/Tambahan">Lauk/Tambahan</option>
            </select>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setShowNewMenuModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-stone-300"
              >
                Batal
              </button>
              <button
                disabled={submitting}
                onClick={handleCreateQuickMenu}
                className="flex-1 py-2.5 rounded-xl bg-amber-700 text-white font-semibold"
              >
                Simpan & Tambah
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom One-Time Item Modal */}
      {showCustomItemModal && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-lg">Item Custom (Sekali Pakai)</h3>
            <input
              type="text"
              placeholder="Contoh: Tambahan Sambal / Bungkus"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
            />
            <input
              type="number"
              placeholder="Harga (Rp)"
              value={customPrice}
              onChange={(e) => setCustomPrice(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
            />
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setShowCustomItemModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-stone-300"
              >
                Batal
              </button>
              <button
                onClick={handleAddCustomItem}
                className="flex-1 py-2.5 rounded-xl bg-amber-700 text-white font-semibold"
              >
                Masukkan Nota
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Void Open Bill Modal */}
      {voidTarget && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-lg text-red-700">
              Batalkan Tagihan ({voidTarget.customerLabel || "Pelanggan"})
            </h3>
            <input
              type="text"
              placeholder="Alasan pembatalan (wajib)"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
            />
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setVoidTarget(null)}
                className="flex-1 py-2.5 rounded-xl border border-stone-300"
              >
                Kembali
              </button>
              <button
                disabled={submitting || !voidReason.trim()}
                onClick={handleVoidOpenBill}
                className="flex-1 py-2.5 rounded-xl bg-red-600 text-white font-semibold disabled:opacity-50"
              >
                Ya, Batalkan
              </button>
            </div>
          </div>
        </div>
      )}

      <ReceiptPrint transaction={receiptToPrint} cashierName={user.name} />
    </>
  );
}
