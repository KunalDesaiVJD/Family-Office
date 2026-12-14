import "server-only";

import type { AuthUserRecord, SessionRecord, UserStore } from "@api/auth/userStore";
import { getDb } from "../db";

const ms = (d: Date | null): number | null => (d ? d.getTime() : null);
const date = (n: number | null | undefined): Date | null | undefined =>
  n === undefined ? undefined : n === null ? null : new Date(n);

/** UserStore backed by the User, UserCredential and UserSession tables. */
export class PrismaUserStore implements UserStore {
  private async load(where: { id: string } | { tenantId_email: { tenantId: string; email: string } }) {
    const u = await getDb().user.findUnique({ where, include: { credential: true, role: { select: { key: true } } } });
    if (!u || !u.credential) return undefined;
    const record: AuthUserRecord = {
      id: u.id,
      tenantId: u.tenantId,
      email: u.email,
      name: u.name,
      role: u.role.key,
      active: u.status === "ACTIVE",
      passwordHash: u.credential.passwordHash,
      totpSecretEnc: u.credential.totpSecretEnc,
      totpConfirmed: u.credential.totpEnabledAt !== null,
      failedAttempts: u.credential.failedAttempts,
      lockedUntil: ms(u.credential.lockedUntil),
    };
    return record;
  }

  findByEmail(tenantId: string, email: string) {
    return this.load({ tenantId_email: { tenantId, email: email.trim().toLowerCase() } });
  }

  findById(id: string) {
    return this.load({ id });
  }

  async update(id: string, patch: Partial<AuthUserRecord>) {
    await getDb().userCredential.update({
      where: { userId: id },
      data: {
        passwordHash: patch.passwordHash,
        totpSecretEnc: patch.totpSecretEnc,
        totpEnabledAt: patch.totpConfirmed === undefined ? undefined : patch.totpConfirmed ? new Date() : null,
        failedAttempts: patch.failedAttempts,
        lockedUntil: date(patch.lockedUntil),
      },
    });
    if (patch.failedAttempts === 0) {
      await getDb().user.update({ where: { id }, data: { lastActiveAt: new Date() } });
    }
  }

  async createSession(s: SessionRecord) {
    await getDb().userSession.create({
      data: {
        tenantId: s.tenantId,
        userId: s.userId,
        tokenHash: s.tokenHash,
        mfaPassed: s.mfaPassed,
        expiresAt: new Date(s.expiresAt),
        revokedAt: date(s.revokedAt),
      },
    });
  }

  async findSession(tokenHash: string) {
    const s = await getDb().userSession.findUnique({ where: { tokenHash } });
    if (!s) return undefined;
    const record: SessionRecord = {
      tokenHash: s.tokenHash,
      tenantId: s.tenantId,
      userId: s.userId,
      mfaPassed: s.mfaPassed,
      expiresAt: s.expiresAt.getTime(),
      revokedAt: ms(s.revokedAt),
    };
    return record;
  }

  async updateSession(tokenHash: string, patch: Partial<SessionRecord>) {
    await getDb().userSession.updateMany({
      where: { tokenHash },
      data: { mfaPassed: patch.mfaPassed, revokedAt: date(patch.revokedAt) },
    });
  }
}
