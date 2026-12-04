import { useEffect, useState } from "react";
import { api } from "./lib/api";
import { LoginPage } from "./pages/LoginPage";
import { PosPage } from "./pages/PosPage";
import { OwnerDashboard } from "./pages/OwnerDashboard";
import type { User } from "./types";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [ownerView, setOwnerView] = useState<"dashboard" | "pos">("dashboard");

  useEffect(() => {
    api<{ user?: User } | null>("/api/auth/get-session")
      .then((res) => {
        if (res?.user) setUser(res.user);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function handleLogout() {
    await api("/api/auth/sign-out", { method: "POST" }).catch(() => {});
    setUser(null);
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-100 text-stone-600">
        Memuat POS Warung Makan Kartika...
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onSuccess={(u) => {
          setUser(u);
          setOwnerView(u.role === "OWNER" ? "dashboard" : "pos");
        }}
      />
    );
  }

  if (user.role === "OWNER" && ownerView === "dashboard") {
    return (
      <OwnerDashboard
        user={user}
        onLogout={handleLogout}
        onSwitchToPos={() => setOwnerView("pos")}
      />
    );
  }

  return (
    <PosPage
      user={user}
      onLogout={handleLogout}
      onOpenDashboard={user.role === "OWNER" ? () => setOwnerView("dashboard") : undefined}
    />
  );
}
