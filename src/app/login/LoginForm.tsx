"use client";

import { useActionState } from "react";

import { submitLogin, type LoginState } from "./actions";

const input =
  "h-11 w-full rounded-lg border border-line bg-white px-3 text-base text-ink placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/30 sm:h-10 sm:text-sm";
const button =
  "h-11 w-full rounded-lg bg-brand-blue text-sm font-medium text-white hover:bg-brand-royal disabled:opacity-60 sm:h-10";

function ErrorText({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg border border-red-100 bg-red-50/60 px-3 py-2 text-sm text-red-700">
      {error}
    </p>
  );
}

export function LoginForm() {
  const [state, action, pending] = useActionState(submitLogin, { step: "password" } as LoginState);

  if (state.step === "password") {
    return (
      <form action={action} className="space-y-4">
        <ErrorText error={state.error} />
        <div>
          <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-ink">Email</label>
          <input id="email" name="email" type="email" autoComplete="username" defaultValue={state.email} required className={input} />
        </div>
        <div>
          <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-ink">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required className={input} />
        </div>
        <button type="submit" disabled={pending} className={button}>
          {pending ? "Checking…" : "Continue"}
        </button>
      </form>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <ErrorText error={state.error} />
      {state.step === "enrol" ? (
        <div className="space-y-2 text-sm text-ink">
          <p className="font-medium">Set up two-factor authentication</p>
          <p className="text-muted">
            Scan this QR code with Google Authenticator or Microsoft Authenticator, then enter the 6-digit code it shows.
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element -- inline data URL generated on the server */}
          <img src={state.qr} alt="QR code for your authenticator app" width={208} height={208} className="mx-auto rounded-lg border border-line bg-white p-2" />
          <p className="text-muted">Can&apos;t scan? Choose &quot;Enter a setup key&quot; (time-based) and type this key:</p>
          <p className="break-all rounded-lg bg-slate-50 px-3 py-2 font-mono text-sm tracking-wider">{state.secret}</p>
          <a href={state.uri} className="text-sm text-brand-blue underline">Open in an authenticator app on this phone</a>
        </div>
      ) : (
        <p className="text-sm text-muted">Enter the 6-digit code from your authenticator app.</p>
      )}
      <div>
        <label htmlFor="code" className="mb-1.5 block text-sm font-medium text-ink">Code</label>
        <input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          required
          className={input}
        />
      </div>
      <button type="submit" disabled={pending} className={button}>
        {pending ? "Verifying…" : "Sign in"}
      </button>
    </form>
  );
}
