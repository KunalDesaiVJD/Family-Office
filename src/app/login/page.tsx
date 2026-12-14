import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Icon } from "@/components/icons";
import { getSession } from "@/server/auth/session";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await getSession()) redirect("/dashboard");

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl2 bg-gradient-to-br from-brand-blue to-brand-green text-white shadow-sm">
            <Icon name="shield" size={24} />
          </span>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-ink">Family Wealth OS</h1>
          <p className="mt-1 text-sm text-muted">Sign in to the family command centre</p>
        </div>

        <div className="rounded-xl2 border border-line bg-white p-6 shadow-card">
          <LoginForm />
        </div>

        <p className="mt-6 text-center text-xs text-muted">
          Two-factor authentication is required for every user.
        </p>
      </div>
    </div>
  );
}
