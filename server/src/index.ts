import "dotenv/config";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./auth.js";
import shiftsRouter from "./routes/shifts.js";
import menusRouter from "./routes/menus.js";
import transactionsRouter from "./routes/transactions.js";
import dashboardRouter from "./routes/dashboard.js";

const app = express();
const port = Number(process.env.PORT || 3001);

app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
    credentials: true,
  })
);

app.all("/api/auth/*", toNodeHandler(auth));

app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.use("/api/shifts", shiftsRouter);
app.use("/api/menus", menusRouter);
app.use("/api/transactions", transactionsRouter);
app.use("/api/dashboard", dashboardRouter);

app.get("/api/audit-logs", (req, res, next) => {
  req.url = "/audit-logs";
  dashboardRouter(req, res, next);
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Terjadi kesalahan pada server." });
});

app.listen(port, () => {
  console.log(`POS Warung Makan Kartika server listening on http://localhost:${port}`);
});
