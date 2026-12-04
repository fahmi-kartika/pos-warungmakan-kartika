import "dotenv/config";
import { eq } from "drizzle-orm";
import { auth } from "../auth.js";
import { db, pool } from "./index.js";
import { menus, user } from "./schema.js";
import { hashPin } from "../lib/pin.js";

async function ensureUser(params: {
  username: string;
  password: string;
  name: string;
  email: string;
  role: "OWNER" | "CASHIER";
  pin?: string;
}) {
  const [existing] = await db
    .select()
    .from(user)
    .where(eq(user.username, params.username))
    .limit(1);

  if (existing) {
    console.log(`User '${params.username}' sudah ada, dilewati.`);
    return existing.id;
  }

  const res = await auth.api.signUpEmail({
    body: {
      email: params.email,
      password: params.password,
      name: params.name,
      username: params.username,
    },
  });

  await db
    .update(user)
    .set({
      role: params.role,
      ownerPinHash: params.pin ? hashPin(params.pin) : null,
      isActive: true,
    })
    .where(eq(user.id, res.user.id));

  console.log(`User '${params.username}' (${params.role}) berhasil dibuat.`);
  return res.user.id;
}

async function seedMenus(ownerId: string) {
  const existing = await db.select().from(menus).limit(1);
  if (existing.length > 0) {
    console.log("Daftar menu sudah terisi, dilewati.");
    return;
  }

  const initialMenus = [
    { name: "Nasi Rames", category: "Makanan", price: 15000 },
    { name: "Ayam Bakar", category: "Makanan", price: 18000 },
    { name: "Ayam Goreng", category: "Makanan", price: 17000 },
    { name: "Soto Ayam", category: "Makanan", price: 14000 },
    { name: "Nasi Goreng", category: "Makanan", price: 16000 },
    { name: "Pecel Lele", category: "Makanan", price: 15000 },
    { name: "Es Teh Manis", category: "Minuman", price: 4000 },
    { name: "Teh Hangat", category: "Minuman", price: 3500 },
    { name: "Es Jeruk", category: "Minuman", price: 5000 },
    { name: "Kopi Hitam", category: "Minuman", price: 5000 },
    { name: "Air Mineral", category: "Minuman", price: 4000 },
    { name: "Kerupuk", category: "Lauk/Tambahan", price: 2000 },
    { name: "Tempe Goreng", category: "Lauk/Tambahan", price: 3000 },
    { name: "Tahu Goreng", category: "Lauk/Tambahan", price: 3000 },
    { name: "Telur Dadar", category: "Lauk/Tambahan", price: 5000 },
  ];

  await db.insert(menus).values(
    initialMenus.map((m) => ({
      ...m,
      isActive: true,
      needsReview: false,
      createdBy: ownerId,
    }))
  );
  console.log(`${initialMenus.length} menu awal berhasil ditambahkan.`);
}

async function main() {
  const ownerId = await ensureUser({
    username: "owner",
    password: "owner12345",
    name: "Owner Kartika",
    email: "owner@warungkartika.local",
    role: "OWNER",
    pin: "123456",
  });

  await ensureUser({
    username: "kasir",
    password: "kasir12345",
    name: "Kasir Budi",
    email: "kasir@warungkartika.local",
    role: "CASHIER",
  });

  await seedMenus(ownerId);
  await pool.end();
}

main().catch((err) => {
  console.error("Seed gagal:", err);
  process.exit(1);
});
