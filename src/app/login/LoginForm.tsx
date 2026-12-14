"use client";

import { useActionState } from "react";

import { submitLogin, type LoginState } from "./actions";

import { fieldClass, labelClass } from "@/components/ui/form";

const input = `${fieldClass} sm:h-11 sm:text-[15px]`;
const button =
  "h-11 w-full rounded-full bg-brand-blue text-[15px] font-medium text-white shadow-button transition duration-200 ease-smooth hover:bg-[#1d4fd8] active:scale-[0.98] disabled:opacity-60";

function ErrorText({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <p role="alert" className="animate-fade-in rounded-xl bg-red-500/[0.07] px-3.5 py-2.5 text-sm text-red-700">
      {error}
    </p>
  );
}

export function LoginForm() {
  const [state, action, pending] = useActionState(submitLogin, { step: "password" } as LoginState);

  if (state.step === "password") {
    return (
      <form action={action} className="space-y-5">
        <ErrorText error={state.error} />
        <div>
          <label htmlFor="email" className={labelClass}>Email</label>
          <input id="email" name="email" type="email" autoComplete="username" defaultValue={state.email} required className={input} />
        </div>
        <div>
          <label htmlFor="password" className={labelClass}>Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required className={input} />
        </div>
        <button type="submit" disabled={pending} className={button}>
          {pending ? "Checking…" : "Continue"}
        </button>
      </form>
    );
  }

  return (
    <form action={action} className="space-y-5">
      <ErrorText error={state.error} />
      {state.step === "enrol" ? (
        <div className="space-y-3 text-sm text-ink">
          <p className="text-[17px] font-semibold">Set up two-factor authentication</p>
          <p className="text-muted">
            Scan this QR code with Google Authenticator or Microsoft Authenticator, then enter the 6-digit code it shows.
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element -- inline data URL generated on the server */}
          <img src={state.qr} alt="QR code for your authenticator app" width={208} height={208} className="mx-auto rounded-2xl bg-white p-3 shadow-card" />
          <p className="text-muted">Can&apos;t scan? Choose &quot;Enter a setup key&quot; (time-based) and type this key:</p>
          <p className="break-all rounded-xl bg-slate-900/[0.04] px-3.5 py-2.5 text-center font-mono text-sm tracking-wider">{state.secret}</p>
          <a href={state.uri} className="block text-center text-sm font-medium text-brand-blue hover:text-brand-royal">Open in an authenticator app on this phone</a>
        </div>
      ) : (
        <div>
          <p className="text-[17px] font-semibold text-ink">Two-factor authentication</p>
          <p className="mt-1 text-sm text-muted">Enter the 6-digit code from your authenticator app.</p>
        </div>
      )}
      <div>
        <label htmlFor="code" className={labelClass}>Code</label>
        <input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          required
          autoFocus
          placeholder="000 000"
          className={`${input} text-center font-mono text-lg tracking-[0.35em] sm:text-lg`}
        />
      </div>
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Verifying…" : "Sign in"}
      </button>
    </form>
  );
}
