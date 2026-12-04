import type { Request, Response, NextFunction } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../auth.js";

export interface AuthedUser {
  id: string;
  name: string;
  username?: string | null;
  role: string;
  isActive?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthedUser;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session?.user) {
      res.status(401).json({ error: "Sesi tidak valid atau sudah berakhir. Silakan login kembali." });
      return;
    }

    const u = session.user as unknown as AuthedUser;
    if (u.isActive === false) {
      res.status(403).json({ error: "Akun dinonaktifkan." });
      return;
    }

    req.user = u;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles: Array<"OWNER" | "CASHIER">) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if (!roles.includes(req.user.role as "OWNER" | "CASHIER")) {
      res.status(403).json({ error: "Akses ditolak untuk peran Anda." });
      return;
    }
    next();
  };
}
