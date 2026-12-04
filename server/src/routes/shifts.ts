import { Router } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { auditLogs, shifts, transactions, user } from "../db/schema.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const openShiftSchema = z.object({
  opening_cash: z.number().int().min(0),
});

const closeShiftSchema = z.object({
  closing_cash_actual: z.number().int().min(0),
  force: z.boolean().optional(),
});

router.get("/active", async (_req, res, next) => {
  try {
    const [activeShift] = await db
      .select({
        id: shifts.id,
        cashierId: shifts.cashierId,
        cashierName: user.name,
        openedAt: shifts.openedAt,
        openingCash: shifts.openingCash,
        status: shifts.status,
      })
      .from(shifts)
      .innerJoin(user, eq(shifts.cashierId, user.id))
      .where(eq(shifts.status, "OPEN"))
      .orderBy(desc(shifts.openedAt))
      .limit(1);

    const [openBills] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(transactions)
      .where(eq(transactions.status, "OPEN"));

    res.json({
      shift: activeShift ?? null,
      openBillsCount: openBills?.count ?? 0,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/open", requireRole("CASHIER", "OWNER"), async (req, res, next) => {
  try {
    const parsed = openShiftSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Nominal kas awal tidak valid.", details: parsed.error.flatten() });
      return;
    }

    const [existing] = await db
      .select()
      .from(shifts)
      .where(eq(shifts.status, "OPEN"))
      .limit(1);

    if (existing) {
      res.status(409).json({ error: "Masih ada shift yang terbuka.", shift: existing });
      return;
    }

    const [created] = await db
      .insert(shifts)
      .values({
        cashierId: req.user!.id,
        openingCash: parsed.data.opening_cash,
        status: "OPEN",
      })
      .returning();

    res.status(201).json({ shift: created });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/close", requireRole("CASHIER", "OWNER"), async (req, res, next) => {
  try {
    const shiftId = Number(req.params.id);
    if (!Number.isInteger(shiftId) || shiftId <= 0) {
      res.status(400).json({ error: "ID shift tidak valid." });
      return;
    }

    const parsed = closeShiftSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Nominal uang fisik tidak valid." });
      return;
    }

    const [shift] = await db.select().from(shifts).where(eq(shifts.id, shiftId)).limit(1);
    if (!shift) {
      res.status(404).json({ error: "Shift tidak ditemukan." });
      return;
    }
    if (shift.status !== "OPEN") {
      res.status(400).json({ error: "Shift sudah ditutup." });
      return;
    }

    const [openBills] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(transactions)
      .where(eq(transactions.status, "OPEN"));

    if ((openBills?.count ?? 0) > 0 && !parsed.data.force) {
      res.status(409).json({
        error: `Masih ada ${openBills.count} tagihan aktif (Open Bill) yang belum dibayar.`,
        openBillsCount: openBills.count,
      });
      return;
    }

    const [cashSales] = await db
      .select({
        total: sql<number>`coalesce(sum(${transactions.totalAmount}), 0)::int`,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.shiftId, shiftId),
          eq(transactions.status, "PAID"),
          eq(transactions.paymentMethod, "CASH")
        )
      );

    const closingCashExpected = shift.openingCash + (cashSales?.total ?? 0);
    const closingCashActual = parsed.data.closing_cash_actual;
    const difference = closingCashActual - closingCashExpected;

    const [updated] = await db.transaction(async (tx) => {
      const resShift = await tx
        .update(shifts)
        .set({
          status: "CLOSED",
          closedAt: new Date(),
          closingCashActual,
          closingCashExpected,
        })
        .where(eq(shifts.id, shiftId))
        .returning();

      await tx.insert(auditLogs).values({
        userId: req.user!.id,
        action: "CLOSE_SHIFT",
        entityType: "shift",
        entityId: String(shiftId),
        metadata: {
          openingCash: shift.openingCash,
          cashSales: cashSales?.total ?? 0,
          closingCashExpected,
          closingCashActual,
          difference,
        },
      });

      return resShift;
    });

    res.json({
      shift: updated,
      summary: {
        openingCash: shift.openingCash,
        cashSales: cashSales?.total ?? 0,
        closingCashExpected,
        closingCashActual,
        difference,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
