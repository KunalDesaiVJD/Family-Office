import { AppShell } from "@/components/layout/AppShell";
import { AuthProvider } from "@/auth/AuthContext";

// Every screen reads live data from the database on each request.
export const dynamic = "force-dynamic";

export default function AppGroupLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // AuthProvider supplies the tenant-aware (mock) user context to the shell.
  return (
    <AuthProvider>
      <AppShell>{children}</AppShell>
    </AuthProvider>
  );
}
