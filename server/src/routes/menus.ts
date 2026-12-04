import { Router } from "express";
import { and, asc, eq, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db/index.js";
import { auditLogs, menus } from "../db/schema.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const createMenuSchema = z.object({
  name: z.string().trim().min(1).max(100),
  category: z.string().trim().min(1).max(50),
  price: z.number().int().min(0),
});

const updateMenuSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  category: z.string().trim().min(1).max(50).optional(),
  price: z.number().int().min(0).optional(),
  is_active: z.boolean().optional(),
  needs_review: z.boolean().optional(),
});

router.get("/", async (req, res, next) => {
  try {
    const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const includeInactive =
      req.query.includeInactive === "true" && req.user?.role === "OWNER";

    const conditions = [];
    if (!includeInactive) {
      conditions.push(eq(menus.isActive, true));
    }
    if (category && category !== "Semua") {
      conditions.push(eq(menus.category, category));
    }
    if (q) {
      conditions.push(or(ilike(menus.name, `%${q}%`), ilike(menus.category, `%${q}%`)));
    }

    const rows = await db
      .select()
      .from(menus)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(menus.category), asc(menus.name));

    res.json({ menus: rows });
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const parsed = createMenuSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Data menu tidak valid.", details: parsed.error.flatten() });
      return;
    }

    const needsReview = req.user!.role !== "OWNER";

    const [created] = await db
      .insert(menus)
      .values({
        name: parsed.data.name,
        category: parsed.data.category,
        price: parsed.data.price,
        needsReview,
        createdBy: req.user!.id,
      })
      .returning();

    res.status(201).json({ menu: created });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", requireRole("OWNER"), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "ID menu tidak valid." });
      return;
    }

    const parsed = updateMenuSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Data update menu tidak valid." });
      return;
    }

    const [existing] = await db.select().from(menus).where(eq(menus.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: "Menu tidak ditemukan." });
      return;
    }

    const [updated] = await db.transaction(async (tx) => {
      const result = await tx
        .update(menus)
        .set({
          name: parsed.data.name ?? existing.name,
          category: parsed.data.category ?? existing.category,
          price: parsed.data.price ?? existing.price,
          isActive: parsed.data.is_active ?? existing.isActive,
          needsReview: parsed.data.needs_review ?? existing.needsReview,
          updatedAt: new Date(),
        })
        .where(eq(menus.id, id))
        .returning();

      if (parsed.data.price !== undefined && parsed.data.price !== existing.price) {
        await tx.insert(auditLogs).values({
          userId: req.user!.id,
          action: "UPDATE_MENU_PRICE",
          entityType: "menu",
          entityId: String(id),
          metadata: {
            menuName: parsed.data.name ?? existing.name,
            oldPrice: existing.price,
            newPrice: parsed.data.price,
          },
        });
      }

      return result;
    });

    res.json({ menu: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
