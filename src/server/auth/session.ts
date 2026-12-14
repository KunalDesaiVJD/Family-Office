import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { AuthService, PENDING_MFA_TTL_MS, SESSION_TTL_MS, type PublicUser } from "@api/auth/authService";
import { parseKey } from "@api/auth/secretBox";
import { getDb, isDatabaseConfigured } from "../db";
import { PrismaUserStore } from "./prismaUserStore";

export const SESSION_COOKIE = "fwos_session";
export const PENDING_COOKIE = "fwos_pending";

/**
 * AUTH_ENCRYPTION_KEY (32 bytes, base64) seals each user's 2FA seed with
 * AES-256-GCM. It is a server-only environment variable on Vercel, never in
 * the browser bundle or the database.
 */
export function isAuthConfigured(): boolean {
  return isDatabaseConfigured() && Boolean(process.env.AUTH_ENCRYPTION_KEY);
}

export function getAuthService(): AuthService {
  const key = process.env.AUTH_ENCRYPTION_KEY;
  if (!key) throw new Error("AUTH_ENCRYPTION_KEY is not set.");
  return new AuthService(new PrismaUserStore(), parseKey(key));
}

const cookieOptions = (maxAgeMs: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: Math.floor(maxAgeMs / 1000),
});

export async function setPendingCookie(token: string): Promise<void> {
  (await cookies()).set(PENDING_COOKIE, token, cookieOptions(PENDING_MFA_TTL_MS));
}

export async function setSessionCookie(token: string): Promise<void> {
  const jar = await cookies();
  jar.delete(PENDING_COOKIE);
  jar.set(SESSION_COOKIE, token, cookieOptions(SESSION_TTL_MS));
}

export interface SessionContext {
  user: PublicUser;
  tenant: { id: string; name: string; slug: string };
}

// A verified session is remembered for a few seconds, so moving between
// tabs does not re-run the three sign-in queries on every click. Sign-out
// clears it at once; an admin revoking a session takes effect within this.
const SESSION_MEMO_MS = 10_000;
const SESSION_MEMO_MAX = 500;
const sessionMemo = new Map<string, { ctx: SessionContext; until: number }>();

/** Forget a remembered session (call on sign-out). */
export function forgetSession(token: string): void {
  sessionMemo.delete(token);
}

async function loadSession(token: string): Promise<SessionContext | null> {
  const user = await getAuthService().authenticate(token);
  if (!user) return null;
  const tenant = await getDb().tenant.findUnique({
    where: { id: user.tenantId },
    select: { id: true, name: true, slug: true },
  });
  return tenant ? { user, tenant } : null;
}

/** The signed-in user (password and 2FA passed), or null. Cached per request. */
export const getSession = cache(async (): Promise<SessionContext | null> => {
  if (!isAuthConfigured()) return null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const now = Date.now();
  const hit = sessionMemo.get(token);
  if (hit && hit.until > now) return hit.ctx;

  const ctx = await loadSession(token);
  if (!ctx) {
    sessionMemo.delete(token);
    return null;
  }
  if (sessionMemo.size >= SESSION_MEMO_MAX) {
    for (const [k, v] of sessionMemo) if (v.until <= now) sessionMemo.delete(k);
    if (sessionMemo.size >= SESSION_MEMO_MAX) sessionMemo.clear();
  }
  sessionMemo.set(token, { ctx, until: now + SESSION_MEMO_MS });
  return ctx;
});

/** Use in server components and actions that need a signed-in user. */
export async function requireSession(): Promise<SessionContext> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}
