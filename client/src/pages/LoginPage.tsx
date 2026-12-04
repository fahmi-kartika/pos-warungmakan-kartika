import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import type { User } from "../types";

interface LoginPageProps {
  onSuccess: (user: User) => void;
}

export function LoginPage({ onSuccess }: LoginPageProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await api("/api/auth/sign-in/username", {
        method: "POST",
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const session = await api<{ user: User }>("/api/auth/get-session");
      if (!session?.user) {
        throw new Error("Gagal mengambil sesi pengguna.");
      }
      onSuccess(session.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Username atau password salah.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-100 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-stone-200 p-6 sm:p-8">
        <div className="text-center mb-6">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-700 text-white text-xl font-bold mb-3">
            WK
          </div>
          <h1 className="text-2xl font-bold text-stone-900">Warung Makan Kartika</h1>
          <p className="text-sm text-stone-500 mt-1">Masuk ke Sistem Kasir & Pemantauan</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Username</label>
            <input
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Contoh: kasir atau owner"
              className="w-full rounded-xl border border-stone-300 px-4 py-3 text-base focus:border-amber-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Password</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Masukkan password"
              className="w-full rounded-xl border border-stone-300 px-4 py-3 text-base focus:border-amber-600 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-amber-700 hover:bg-amber-800 active:bg-amber-900 text-white font-semibold py-3.5 text-base transition disabled:opacity-50"
          >
            {loading ? "Memproses..." : "Masuk"}
          </button>
        </form>
      </div>
    </div>
  );
}
