import { AppShell } from "@/components/layout/AppShell";
import { AuthProvider } from "@/auth/AuthContext";
import { APP_ROLES, type AppRole } from "@/auth/roles";
import { requireSession } from "@/server/auth/session";
import { LiveProvider } from "@/lib/live/LiveProvider";

// Every screen reads live data from the database on each request.
export const dynamic = "force-dynamic";

export default async function AppGroupLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Signed-in users only (password and 2FA). Others go to /login.
  const { user, tenant } = await requireSession();
  const role: AppRole = user.role in APP_ROLES ? (user.role as AppRole) : "viewer";

  return (
    <AuthProvider session={{ tenant, user: { id: user.id, name: user.name, email: user.email, role } }}>
      <LiveProvider>
        <AppShell>{children}</AppShell>
      </LiveProvider>
    </AuthProvider>
  );
}
