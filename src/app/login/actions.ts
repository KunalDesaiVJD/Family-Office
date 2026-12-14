"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import QRCode from "qrcode";

import { appendAudit } from "@/lib/auditChain";
import { getDb } from "@/server/db";
import {
  PENDING_COOKIE,
  SESSION_COOKIE,
  forgetSession,
  getAuthService,
  isAuthConfigured,
  setPendingCookie,
  setSessionCookie,
} from "@/server/auth/session";
import { loginTenantSlug } from "@/server/tenant";

export type LoginState =
  | { step: "password"; error?: string; email?: string }
  | { step: "verify"; error?: string }
  | { step: "enrol"; secret: string; uri: string; qr: string; error?: string };

const NOT_READY = "Sign-in is not set up on this server yet.";

/** One action for both steps: a form with a code field is the 2FA step. */
export async function submitLogin(prev: LoginState, form: FormData): Promise<LoginState> {
  return form.has("code") ? submitCode(prev, form) : submitPassword(form);
}

async function submitPassword(form: FormData): Promise<LoginState> {
  if (!isAuthConfigured()) return { step: "password", error: NOT_READY };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const slug = loginTenantSlug();
  const tenant = slug ? await getDb().tenant.findUnique({ where: { slug }, select: { id: true } }) : null;
  if (!tenant) return { step: "password", error: NOT_READY };

  const auth = getAuthService();
  const result = await auth.login(tenant.id, email, password);
  if (!result.ok) {
    return {
      step: "password",
      email,
      error:
        result.reason === "locked"
          ? "Too many failed attempts. Try again in 15 minutes."
          : "Email or password is incorrect.",
    };
  }
  await setPendingCookie(result.token);
  if (result.next === "verify_mfa") return { step: "verify" };

  const enrolment = await auth.beginEnrolment(result.token);
  if (!enrolment) return { step: "password", error: "Could not start 2FA set-up. Sign in again." };
  // QR drawn here on the server: the 2FA key never goes to an outside service.
  const svg = await QRCode.toString(enrolment.uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  const qr = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return { step: "enrol", secret: enrolment.secret, uri: enrolment.uri, qr };
}

async function submitCode(prev: LoginState, form: FormData): Promise<LoginState> {
  if (!isAuthConfigured()) return { step: "password", error: NOT_READY };
  const pending = (await cookies()).get(PENDING_COOKIE)?.value ?? "";
  const code = String(form.get("code") ?? "").replace(/\s+/g, "");
  const result = await getAuthService().verifyMfa(pending, code);
  if (!result.ok) {
    if (result.reason === "invalid_code") return { ...prev, error: "That code is not valid. Check the time on your phone and try again." };
    if (result.reason === "locked") return { step: "password", error: "Too many failed attempts. Try again in 15 minutes." };
    return { step: "password", error: "Your sign-in expired. Enter your password again." };
  }
  await setSessionCookie(result.token);
  await appendAudit(getDb(), {
    tenantId: result.user.tenantId,
    actor: result.user.email,
    action: prev.step === "enrol" ? "SIGN_IN_2FA_ENROLLED" : "SIGN_IN",
    entity: `User · ${result.user.email}`,
  });
  redirect("/dashboard");
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) forgetSession(token);
  if (token && isAuthConfigured()) await getAuthService().logout(token);
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}
