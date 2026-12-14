// Portal login: password first, then a mandatory 6-digit authenticator code.
// A password-only session is "pending MFA" and can do nothing but finish 2FA.

import { createHash, randomBytes } from "node:crypto";
import { verifyPassword } from "./password";
import { open, seal } from "./secretBox";
import { generateTotpSecret, otpauthUri, verifyTotp } from "./totp";
import type { AuthUserRecord, UserStore } from "./userStore";

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;
export const PENDING_MFA_TTL_MS = 5 * 60 * 1000;
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export type LoginResult =
  | { ok: true; token: string; next: "verify_mfa" | "enrol_mfa" }
  | { ok: false; reason: "invalid_credentials" | "locked" };

export type MfaResult =
  | { ok: true; token: string; user: PublicUser }
  | { ok: false; reason: "invalid_session" | "invalid_code" | "locked" };

export interface PublicUser {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: string;
}

export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

const newToken = (): string => randomBytes(32).toString("base64url");

const toPublic = (u: AuthUserRecord): PublicUser => ({
  id: u.id,
  tenantId: u.tenantId,
  email: u.email,
  name: u.name,
  role: u.role,
});

export class AuthService {
  constructor(
    private readonly store: UserStore,
    private readonly encryptionKey: Buffer,
    private readonly now: () => number = Date.now,
  ) {}

  private async recordFailure(user: AuthUserRecord): Promise<void> {
    const failedAttempts = user.failedAttempts + 1;
    await this.store.update(user.id, {
      failedAttempts,
      lockedUntil: failedAttempts >= MAX_FAILED_ATTEMPTS ? this.now() + LOCKOUT_MS : user.lockedUntil,
    });
  }

  private isLocked(user: AuthUserRecord): boolean {
    return user.lockedUntil !== null && user.lockedUntil > this.now();
  }

  async login(tenantId: string, email: string, password: string): Promise<LoginResult> {
    const user = await this.store.findByEmail(tenantId, email);
    if (!user || !user.active) return { ok: false, reason: "invalid_credentials" };
    if (this.isLocked(user)) return { ok: false, reason: "locked" };
    if (!(await verifyPassword(password, user.passwordHash))) {
      await this.recordFailure(user);
      return { ok: false, reason: "invalid_credentials" };
    }
    const token = newToken();
    await this.store.createSession({
      tokenHash: hashToken(token),
      tenantId: user.tenantId,
      userId: user.id,
      mfaPassed: false,
      expiresAt: this.now() + PENDING_MFA_TTL_MS,
      revokedAt: null,
    });
    return { ok: true, token, next: user.totpConfirmed ? "verify_mfa" : "enrol_mfa" };
  }

  /**
   * First-time 2FA enrolment: stores a sealed seed and returns the QR URI.
   * Until a code from it is accepted, a fresh sign-in starts enrolment again
   * with a new seed, so an abandoned set-up never locks the user out.
   */
  async beginEnrolment(pendingToken: string): Promise<{ secret: string; uri: string } | null> {
    const session = await this.liveSession(pendingToken);
    if (!session || session.mfaPassed) return null;
    const user = await this.store.findById(session.userId);
    if (!user || user.totpConfirmed) return null;
    const secret = generateTotpSecret();
    await this.store.update(user.id, { totpSecretEnc: seal(secret, this.encryptionKey) });
    return { secret, uri: otpauthUri(secret, user.email) };
  }

  async verifyMfa(pendingToken: string, code: string): Promise<MfaResult> {
    const session = await this.liveSession(pendingToken);
    if (!session || session.mfaPassed) return { ok: false, reason: "invalid_session" };
    const user = await this.store.findById(session.userId);
    if (!user || !user.totpSecretEnc) return { ok: false, reason: "invalid_session" };
    if (this.isLocked(user)) return { ok: false, reason: "locked" };

    const secret = open(user.totpSecretEnc, this.encryptionKey);
    if (!verifyTotp(secret, code, this.now())) {
      await this.recordFailure(user);
      return { ok: false, reason: "invalid_code" };
    }

    // Rotate: the pending token dies, a fresh full session is issued.
    await this.store.updateSession(hashToken(pendingToken), { revokedAt: this.now() });
    await this.store.update(user.id, { failedAttempts: 0, lockedUntil: null, ...(user.totpConfirmed ? {} : { totpConfirmed: true }) });
    const token = newToken();
    await this.store.createSession({
      tokenHash: hashToken(token),
      tenantId: user.tenantId,
      userId: user.id,
      mfaPassed: true,
      expiresAt: this.now() + SESSION_TTL_MS,
      revokedAt: null,
    });
    return { ok: true, token, user: toPublic(user) };
  }

  /** The signed-in user for a full (2FA-passed) session, else null. */
  async authenticate(token: string): Promise<PublicUser | null> {
    const session = await this.liveSession(token);
    if (!session || !session.mfaPassed) return null;
    const user = await this.store.findById(session.userId);
    return user && user.active ? toPublic(user) : null;
  }

  async logout(token: string): Promise<void> {
    await this.store.updateSession(hashToken(token), { revokedAt: this.now() });
  }

  private async liveSession(token: string) {
    if (!token) return undefined;
    const s = await this.store.findSession(hashToken(token));
    if (!s || s.revokedAt !== null || s.expiresAt <= this.now()) return undefined;
    return s;
  }
}
