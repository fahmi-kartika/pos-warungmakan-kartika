import { Router } from "express";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import {
  auditLogs,
  menus,
  shifts,
  transactionItems,
  transactions,
  user,
} from "../db/schema.js";
import { hashPin } from "../lib/pin.js";
import { getJakartaDayRange } from "../lib/receipt.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth, requireRole("OWNER"));

router.get("/summary", async (req, res, next) => {
  try {
    const dateParam = typeof req.query.date === "string" ? req.query.date : undefined;
    const { start, end, dateStr } = getJakartaDayRange(dateParam);

    const [paidStats] = await db
      .select({
        totalOmzet: sql<number>`coalesce(sum(${transactions.totalAmount}), 0)::int`,
        cashOmzet: sql<number>`coalesce(sum(case when ${transactions.paymentMethod} = 'CASH' then ${transactions.totalAmount} else 0 end), 0)::int`,
        qrisOmzet: sql<number>`coalesce(sum(case when ${transactions.paymentMethod} = 'QRIS' then ${transactions.totalAmount} else 0 end), 0)::int`,
        paidCount: sql<number>`count(*)::int`,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.status, "PAID"),
          gte(transactions.transactionAt, start),
          lt(transactions.transactionAt, end)
        )
      );

    const [openStats] = await db
      .select({
        openBillsCount: sql<number>`count(*)::int`,
        openBillsTotal: sql<number>`coalesce(sum(${transactions.totalAmount}), 0)::int`,
      })
      .from(transactions)
      .where(eq(transactions.status, "OPEN"));

    const [voidStats] = await db
      .select({
        voidCount: sql<number>`count(*)::int`,
        voidTotal: sql<number>`coalesce(sum(${transactions.totalAmount}), 0)::int`,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.status, "VOID"),
          gte(transactions.transactionAt, start),
          lt(transactions.transactionAt, end)
        )
      );

    const [latestShift] = await db
      .select({
        id: shifts.id,
        cashierName: user.name,
        openedAt: shifts.openedAt,
        closedAt: shifts.closedAt,
        openingCash: shifts.openingCash,
        closingCashActual: shifts.closingCashActual,
        closingCashExpected: shifts.closingCashExpected,
        status: shifts.status,
      })
      .from(shifts)
      .innerJoin(user, eq(shifts.cashierId, user.id))
      .orderBy(desc(shifts.openedAt))
      .limit(1);

    let shiftSummary = null;
    if (latestShift) {
      let expectedCash = latestShift.closingCashExpected;
      if (latestShift.status === "OPEN") {
        const [shiftCash] = await db
          .select({
            total: sql<number>`coalesce(sum(${transactions.totalAmount}), 0)::int`,
          })
          .from(transactions)
          .where(
            and(
              eq(transactions.shiftId, latestShift.id),
              eq(transactions.status, "PAID"),
              eq(transactions.paymentMethod, "CASH")
            )
          );
        expectedCash = latestShift.openingCash + (shiftCash?.total ?? 0);
      }
      shiftSummary = {
        ...latestShift,
        closingCashExpected: expectedCash,
        difference:
          latestShift.closingCashActual !== null && expectedCash !== null
            ? latestShift.closingCashActual - expectedCash
            : null,
      };
    }

    const [reviewMenus] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(menus)
      .where(and(eq(menus.isActive, true), eq(menus.needsReview, true)));

    res.json({
      date: dateStr,
      totalOmzet: paidStats?.totalOmzet ?? 0,
      cashOmzet: paidStats?.cashOmzet ?? 0,
      qrisOmzet: paidStats?.qrisOmzet ?? 0,
      paidCount: paidStats?.paidCount ?? 0,
      openBillsCount: openStats?.openBillsCount ?? 0,
      openBillsTotal: openStats?.openBillsTotal ?? 0,
      voidCount: voidStats?.voidCount ?? 0,
      voidTotal: voidStats?.voidTotal ?? 0,
      needsReviewMenusCount: reviewMenus?.count ?? 0,
      shift: shiftSummary,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/top-menus", async (req, res, next) => {
  try {
    const fromParam = typeof req.query.from === "string" ? req.query.from : undefined;
    const toParam = typeof req.query.to === "string" ? req.query.to : undefined;
    const { start } = getJakartaDayRange(fromParam);
    const { end } = getJakartaDayRange(toParam ?? fromParam);

    const rows = await db
      .select({
        itemName: transactionItems.itemName,
        totalQty: sql<number>`sum(${transactionItems.quantity})::int`,
        totalRevenue: sql<number>`sum(${transactionItems.subtotal})::int`,
      })
      .from(transactionItems)
      .innerJoin(transactions, eq(transactionItems.transactionId, transactions.id))
      .where(
        and(
          eq(transactions.status, "PAID"),
          gte(transactions.transactionAt, start),
          lt(transactions.transactionAt, end)
        )
      )
      .groupBy(transactionItems.itemName)
      .orderBy(desc(sql`sum(${transactionItems.quantity})`))
      .limit(10);

    res.json({ topMenus: rows });
  } catch (err) {
    next(err);
  }
});

router.get("/audit-logs", async (_req, res, next) => {
  try {
    const rows = await db
      .select({
        id: auditLogs.id,
        userId: auditLogs.userId,
        userName: user.name,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .innerJoin(user, eq(auditLogs.userId, user.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);

    res.json({ logs: rows });
  } catch (err) {
    next(err);
  }
});

const pinSchema = z.object({
  pin: z.string().regex(/^\d{4,8}$/, "PIN harus berupa 4-8 digit angka."),
});

router.post("/owner-pin", async (req, res, next) => {
  try {
    const parsed = pinSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? "PIN tidak valid." });
      return;
    }

    await db
      .update(user)
      .set({ ownerPinHash: hashPin(parsed.data.pin), updatedAt: new Date() })
      .where(eq(user.id, req.user!.id));

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
