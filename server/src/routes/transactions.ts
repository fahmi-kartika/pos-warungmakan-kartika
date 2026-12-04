import crypto from "node:crypto";
import { Router } from "express";
import { and, desc, eq, gte, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import {
  auditLogs,
  receiptCounters,
  shifts,
  transactionItems,
  transactions,
  user,
} from "../db/schema.js";
import { verifyPin } from "../lib/pin.js";
import {
  formatReceiptNumber,
  getJakartaDateKey,
  getJakartaDayRange,
} from "../lib/receipt.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const itemSchema = z.object({
  menu_id: z.number().int().positive().nullable().optional(),
  item_name: z.string().trim().min(1).max(100),
  unit_price: z.number().int().min(0),
  quantity: z.number().int().positive(),
});

const createTxSchema = z.object({
  idempotency_key: z.string().trim().min(8).max(128),
  customer_label: z.string().trim().max(80).nullable().optional(),
  status: z.enum(["OPEN", "PAID"]),
  payment_method: z.enum(["CASH", "QRIS"]).nullable().optional(),
  amount_paid: z.number().int().min(0).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  items: z.array(itemSchema).min(1),
});

const updateItemsSchema = z.object({
  customer_label: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  items: z.array(itemSchema).min(1),
});

const paySchema = z.object({
  payment_method: z.enum(["CASH", "QRIS"]),
  amount_paid: z.number().int().min(0).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

const voidSchema = z.object({
  void_reason: z.string().trim().min(2).max(300),
  owner_pin: z.string().trim().optional(),
});

const backdateSchema = z.object({
  idempotency_key: z.string().trim().min(8).max(128),
  transaction_at: z.string().datetime({ offset: true }),
  payment_method: z.enum(["CASH", "QRIS"]),
  amount_paid: z.number().int().min(0).optional(),
  customer_label: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().min(2).max(500),
  items: z.array(itemSchema).min(1),
});

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function nextReceiptNumber(tx: DbTx, at: Date): Promise<string> {
  const dateKey = getJakartaDateKey(at);
  const [counter] = await tx
    .insert(receiptCounters)
    .values({ dateKey, lastSeq: 1 })
    .onConflictDoUpdate({
      target: receiptCounters.dateKey,
      set: { lastSeq: sql`${receiptCounters.lastSeq} + 1` },
    })
    .returning();
  return formatReceiptNumber(dateKey, counter.lastSeq);
}

function calculateItems(items: z.infer<typeof itemSchema>[]) {
  const normalized = items.map((item) => ({
    menuId: item.menu_id ?? null,
    itemName: item.item_name,
    unitPrice: item.unit_price,
    quantity: item.quantity,
    subtotal: item.unit_price * item.quantity,
  }));
  const totalAmount = normalized.reduce((sum, i) => sum + i.subtotal, 0);
  return { normalized, totalAmount };
}

async function attachItems<T extends { id: string }>(rows: T[]) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const allItems = await db
    .select()
    .from(transactionItems)
    .where(inArray(transactionItems.transactionId, ids));
  const byTx = new Map<string, typeof allItems>();
  for (const item of allItems) {
    const arr = byTx.get(item.transactionId) ?? [];
    arr.push(item);
    byTx.set(item.transactionId, arr);
  }
  return rows.map((r) => ({ ...r, items: byTx.get(r.id) ?? [] }));
}

router.get("/open", async (_req, res, next) => {
  try {
    const rows = await db
      .select()
      .from(transactions)
      .where(eq(transactions.status, "OPEN"))
      .orderBy(desc(transactions.createdAt));

    res.json({ transactions: await attachItems(rows) });
  } catch (err) {
    next(err);
  }
});

router.get("/", requireRole("OWNER"), async (req, res, next) => {
  try {
    const dateParam = typeof req.query.date === "string" ? req.query.date : undefined;
    const statusParam = typeof req.query.status === "string" ? req.query.status : "";
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    const conditions = [];
    if (dateParam) {
      const { start, end } = getJakartaDayRange(dateParam);
      conditions.push(gte(transactions.transactionAt, start));
      conditions.push(lt(transactions.transactionAt, end));
    }
    if (statusParam && ["OPEN", "PAID", "VOID"].includes(statusParam)) {
      conditions.push(eq(transactions.status, statusParam));
    }
    if (q) {
      conditions.push(
        or(
          ilike(transactions.receiptNumber, `%${q}%`),
          ilike(transactions.customerLabel, `%${q}%`),
          ilike(transactions.notes, `%${q}%`)
        )
      );
    }

    const rows = await db
      .select()
      .from(transactions)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(transactions.transactionAt))
      .limit(200);

    res.json({ transactions: await attachItems(rows) });
  } catch (err) {
    next(err);
  }
});

router.post("/", requireRole("CASHIER", "OWNER"), async (req, res, next) => {
  try {
    const parsed = createTxSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Data transaksi tidak valid.", details: parsed.error.flatten() });
      return;
    }
    const data = parsed.data;

    const [existing] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.idempotencyKey, data.idempotency_key))
      .limit(1);

    if (existing) {
      const [withItems] = await attachItems([existing]);
      res.json({ transaction: withItems, idempotent: true });
      return;
    }

    const [activeShift] = await db
      .select()
      .from(shifts)
      .where(eq(shifts.status, "OPEN"))
      .limit(1);

    if (!activeShift) {
      res.status(400).json({ error: "Warung belum dibuka. Buka shift & input kas awal terlebih dahulu." });
      return;
    }

    const { normalized, totalAmount } = calculateItems(data.items);
    const now = new Date();

    let paymentMethod: "CASH" | "QRIS" | null = null;
    let amountPaid: number | null = null;
    let changeAmount: number | null = null;

    if (data.status === "PAID") {
      if (!data.payment_method) {
        res.status(400).json({ error: "Metode pembayaran wajib dipilih." });
        return;
      }
      paymentMethod = data.payment_method;
      if (paymentMethod === "CASH") {
        amountPaid = data.amount_paid ?? totalAmount;
        if (amountPaid < totalAmount) {
          res.status(400).json({ error: "Uang diterima kurang dari total tagihan." });
          return;
        }
        changeAmount = amountPaid - totalAmount;
      } else {
        amountPaid = totalAmount;
        changeAmount = 0;
      }
    }

    const created = await db.transaction(async (tx) => {
      const txId = `tx_${crypto.randomUUID()}`;
      const receiptNumber =
        data.status === "PAID" ? await nextReceiptNumber(tx, now) : null;

      const [inserted] = await tx
        .insert(transactions)
        .values({
          id: txId,
          idempotencyKey: data.idempotency_key,
          shiftId: activeShift.id,
          receiptNumber,
          customerLabel: data.customer_label ?? null,
          notes: data.notes ?? null,
          isBackdated: false,
          status: data.status,
          paymentMethod,
          totalAmount,
          amountPaid,
          changeAmount,
          createdBy: req.user!.id,
          transactionAt: now,
          paidAt: data.status === "PAID" ? now : null,
        })
        .returning();

      const insertedItems = await tx
        .insert(transactionItems)
        .values(normalized.map((item) => ({ ...item, transactionId: txId })))
        .returning();

      return { ...inserted, items: insertedItems };
    });

    res.status(201).json({ transaction: created });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/items", requireRole("CASHIER", "OWNER"), async (req, res, next) => {
  try {
    const parsed = updateItemsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Daftar item tidak valid." });
      return;
    }

    const [existing] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, String(req.params.id)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: "Tagihan tidak ditemukan." });
      return;
    }
    if (existing.status !== "OPEN") {
      res.status(400).json({ error: "Hanya tagihan OPEN yang dapat diubah." });
      return;
    }

    const { normalized, totalAmount } = calculateItems(parsed.data.items);

    const updated = await db.transaction(async (tx) => {
      await tx
        .delete(transactionItems)
        .where(eq(transactionItems.transactionId, existing.id));

      const insertedItems = await tx
        .insert(transactionItems)
        .values(normalized.map((item) => ({ ...item, transactionId: existing.id })))
        .returning();

      const [txRow] = await tx
        .update(transactions)
        .set({
          totalAmount,
          customerLabel:
            parsed.data.customer_label !== undefined
              ? parsed.data.customer_label
              : existing.customerLabel,
          notes: parsed.data.notes !== undefined ? parsed.data.notes : existing.notes,
        })
        .where(and(eq(transactions.id, existing.id), eq(transactions.status, "OPEN")))
        .returning();
      if (!txRow) {
        throw new Error("ALREADY_SETTLED");
      }

      return { ...txRow, items: insertedItems };
    });

    res.json({ transaction: updated });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/pay", requireRole("CASHIER", "OWNER"), async (req, res, next) => {
  try {
    const parsed = paySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Data pembayaran tidak valid." });
      return;
    }

    const [existing] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, String(req.params.id)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: "Tagihan tidak ditemukan." });
      return;
    }
    if (existing.status !== "OPEN") {
      res.status(400).json({ error: "Tagihan sudah dibayar atau dibatalkan." });
      return;
    }

    const { payment_method, notes } = parsed.data;
    const amountPaid =
      payment_method === "CASH"
        ? parsed.data.amount_paid ?? existing.totalAmount
        : existing.totalAmount;

    if (payment_method === "CASH" && amountPaid < existing.totalAmount) {
      res.status(400).json({ error: "Uang diterima kurang dari total tagihan." });
      return;
    }

    const changeAmount = payment_method === "CASH" ? amountPaid - existing.totalAmount : 0;
    const now = new Date();

    const paid = await db.transaction(async (tx) => {
      const receiptNumber = existing.receiptNumber ?? (await nextReceiptNumber(tx, now));
      const [row] = await tx
        .update(transactions)
        .set({
          status: "PAID",
          receiptNumber,
          paymentMethod: payment_method,
          amountPaid,
          changeAmount,
          notes: notes !== undefined ? notes : existing.notes,
          transactionAt: now,
          paidAt: now,
        })
        .where(and(eq(transactions.id, existing.id), eq(transactions.status, "OPEN")))
        .returning();
      if (!row) {
        throw new Error("ALREADY_SETTLED");
      }
      return row;
    });

    const [withItems] = await attachItems([paid]);
    res.json({ transaction: withItems });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/void", async (req, res, next) => {
  try {
    const parsed = voidSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Alasan pembatalan wajib diisi." });
      return;
    }

    const [existing] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, String(req.params.id)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: "Transaksi tidak ditemukan." });
      return;
    }
    if (existing.status === "VOID") {
      res.status(400).json({ error: "Transaksi sudah dibatalkan sebelumnya." });
      return;
    }

    if (existing.status === "PAID") {
      const pin = parsed.data.owner_pin;
      if (!pin) {
        res.status(403).json({ error: "PIN Owner wajib dimasukkan untuk membatalkan nota lunas." });
        return;
      }

      const owners = await db
        .select({ ownerPinHash: user.ownerPinHash })
        .from(user)
        .where(and(eq(user.role, "OWNER"), eq(user.isActive, true)));

      const pinValid = owners.some((o) => verifyPin(pin, o.ownerPinHash));
      if (!pinValid) {
        res.status(403).json({ error: "PIN Owner salah." });
        return;
      }
    }

    const [voided] = await db.transaction(async (tx) => {
      const result = await tx
        .update(transactions)
        .set({
          status: "VOID",
          voidReason: parsed.data.void_reason,
          voidedBy: req.user!.id,
        })
        .where(eq(transactions.id, existing.id))
        .returning();

      await tx.insert(auditLogs).values({
        userId: req.user!.id,
        action: "VOID_TRANSACTION",
        entityType: "transaction",
        entityId: existing.id,
        metadata: {
          previousStatus: existing.status,
          receiptNumber: existing.receiptNumber,
          totalAmount: existing.totalAmount,
          voidReason: parsed.data.void_reason,
        },
      });

      return result;
    });

    res.json({ transaction: voided });
  } catch (err) {
    next(err);
  }
});

router.post("/backdate", requireRole("OWNER"), async (req, res, next) => {
  try {
    const parsed = backdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Data transaksi backdate tidak valid.", details: parsed.error.flatten() });
      return;
    }
    const data = parsed.data;

    const [existing] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.idempotencyKey, data.idempotency_key))
      .limit(1);

    if (existing) {
      const [withItems] = await attachItems([existing]);
      res.json({ transaction: withItems, idempotent: true });
      return;
    }

    const { normalized, totalAmount } = calculateItems(data.items);
    const txAt = new Date(data.transaction_at);
    const amountPaid =
      data.payment_method === "CASH" ? data.amount_paid ?? totalAmount : totalAmount;

    if (data.payment_method === "CASH" && amountPaid < totalAmount) {
      res.status(400).json({ error: "Uang diterima kurang dari total tagihan." });
      return;
    }

    const changeAmount = data.payment_method === "CASH" ? amountPaid - totalAmount : 0;

    const created = await db.transaction(async (tx) => {
      const txId = `tx_${crypto.randomUUID()}`;
      const receiptNumber = await nextReceiptNumber(tx, txAt);

      const [inserted] = await tx
        .insert(transactions)
        .values({
          id: txId,
          idempotencyKey: data.idempotency_key,
          shiftId: null,
          receiptNumber,
          customerLabel: data.customer_label ?? null,
          notes: data.notes,
          isBackdated: true,
          status: "PAID",
          paymentMethod: data.payment_method,
          totalAmount,
          amountPaid,
          changeAmount,
          createdBy: req.user!.id,
          transactionAt: txAt,
          paidAt: txAt,
        })
        .returning();

      const insertedItems = await tx
        .insert(transactionItems)
        .values(normalized.map((item) => ({ ...item, transactionId: txId })))
        .returning();

      await tx.insert(auditLogs).values({
        userId: req.user!.id,
        action: "CREATE_BACKDATE_TRANSACTION",
        entityType: "transaction",
        entityId: txId,
        metadata: {
          receiptNumber,
          transactionAt: txAt.toISOString(),
          totalAmount,
          notes: data.notes,
        },
      });

      return { ...inserted, items: insertedItems };
    });

    res.status(201).json({ transaction: created });
  } catch (err) {
    next(err);
  }
});

export default router;
