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
    <div className="flex min-h-screen items-center justify-center px-5 py-12">
      <div className="w-full max-w-[420px] animate-fade-up">
        <div className="mb-10 flex flex-col items-center text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-[20px] bg-gradient-to-br from-brand-blue to-brand-green text-white shadow-[0_12px_32px_-8px_rgba(37,99,235,0.55)] ring-1 ring-inset ring-white/20">
            <Icon name="shield" size={30} />
          </span>
          <h1 className="mt-6 text-display-sm font-semibold text-ink">Family Wealth OS</h1>
          <p className="mt-2 text-[15px] text-muted">Sign in to the family command centre.</p>
        </div>

        <div className="rounded-xl3 bg-white/80 p-7 shadow-float backdrop-blur-xl sm:p-8">
          <LoginForm />
        </div>

        <p className="mt-8 flex items-center justify-center gap-1.5 text-center text-[12px] text-muted">
          <Icon name="shield" size={13} />
          Two-factor authentication is required for every user.
        </p>
      </div>
    </div>
  );
}
