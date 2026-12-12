// Portal authentication routes: password, then mandatory authenticator code.
// Session tokens travel only in an HttpOnly, Secure, SameSite=Strict cookie.

import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import type { Env } from "../config/env";
import { AuthService, PENDING_MFA_TTL_MS, SESSION_TTL_MS } from "../auth/authService";
import { parseKey } from "../auth/secretBox";
import type { UserStore } from "../auth/userStore";
import { auditLog } from "../services/auditLog";
import { BadRequestError, NotConfiguredError, UnauthorizedError } from "../errors";

export const SESSION_COOKIE = "fwos_session";

function readCookie(req: Request, name: string): string {
  const header = req.header("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return "";
}

function setSessionCookie(res: Response, env: Env, token: string, maxAgeMs: number): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.nodeEnv === "production",
    sameSite: "strict",
    path: "/",
    maxAge: maxAgeMs,
  });
}

function requireString(body: unknown, key: string): string {
  const value = (body as Record<string, unknown> | undefined)?.[key];
  if (typeof value !== "string" || !value) throw new BadRequestError(`Missing ${key}`);
  return value;
}

export function authRouter(env: Env, store: UserStore): Router {
  const router = Router();
  const service = env.authEncryptionKey
    ? new AuthService(store, parseKey(env.authEncryptionKey))
    : null;

  const withService =
    (handler: (s: AuthService, req: Request, res: Response) => Promise<void>) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!service) throw new NotConfiguredError("Portal login is not configured on this server.");
        await handler(service, req, res);
      } catch (err) {
        next(err);
      }
    };

  router.post(
    "/login",
    withService(async (s, req, res) => {
      const tenantId = req.tenantId as string;
      const email = requireString(req.body, "email");
      const result = await s.login(tenantId, email, requireString(req.body, "password"));
      auditLog.record({ tenantId, actor: email, action: "auth.login", entity: "portal", detail: result.ok ? "password_ok" : result.reason, ipAddress: req.ip });
      if (!result.ok) throw new UnauthorizedError(result.reason === "locked" ? "Account temporarily locked." : "Invalid email or password.");
      setSessionCookie(res, env, result.token, PENDING_MFA_TTL_MS);
      res.json({ next: result.next });
    }),
  );

  router.post(
    "/mfa/enrol",
    withService(async (s, req, res) => {
      const enrolment = await s.beginEnrolment(readCookie(req, SESSION_COOKIE));
      if (!enrolment) throw new UnauthorizedError("Sign in with your password first.");
      res.json({ otpauthUri: enrolment.uri, secret: enrolment.secret });
    }),
  );

  router.post(
    "/mfa/verify",
    withService(async (s, req, res) => {
      const tenantId = req.tenantId as string;
      const result = await s.verifyMfa(readCookie(req, SESSION_COOKIE), requireString(req.body, "code"));
      auditLog.record({ tenantId, actor: result.ok ? result.user.email : "pending-session", action: "auth.mfa", entity: "portal", detail: result.ok ? "success" : result.reason, ipAddress: req.ip });
      if (!result.ok) throw new UnauthorizedError(result.reason === "locked" ? "Account temporarily locked." : "Invalid or expired code.");
      setSessionCookie(res, env, result.token, SESSION_TTL_MS);
      res.json({ user: result.user });
    }),
  );

  router.get(
    "/me",
    withService(async (s, req, res) => {
      const user = await s.authenticate(readCookie(req, SESSION_COOKIE));
      if (!user || user.tenantId !== req.tenantId) throw new UnauthorizedError("Not signed in.");
      res.json({ user });
    }),
  );

  router.post(
    "/logout",
    withService(async (s, req, res) => {
      await s.logout(readCookie(req, SESSION_COOKIE));
      res.clearCookie(SESSION_COOKIE, { path: "/" });
      res.json({ ok: true });
    }),
  );

  return router;
}
