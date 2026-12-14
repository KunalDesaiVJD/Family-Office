// Persistence boundary for portal auth. Phase 1 adds a Prisma implementation
// (UserCredential / UserSession tables); the in-memory one serves tests and
// local development only.

export interface AuthUserRecord {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: string;
  active: boolean;
  passwordHash: string;
  /** Sealed (AES-GCM) 2FA seed; null until the user enrols. */
  totpSecretEnc: string | null;
  /** True once the user has signed in with a code from this seed. */
  totpConfirmed: boolean;
  failedAttempts: number;
  lockedUntil: number | null;
}

export interface SessionRecord {
  tokenHash: string;
  tenantId: string;
  userId: string;
  mfaPassed: boolean;
  expiresAt: number;
  revokedAt: number | null;
}

export interface UserStore {
  findByEmail(tenantId: string, email: string): Promise<AuthUserRecord | undefined>;
  findById(id: string): Promise<AuthUserRecord | undefined>;
  update(id: string, patch: Partial<AuthUserRecord>): Promise<void>;
  createSession(session: SessionRecord): Promise<void>;
  findSession(tokenHash: string): Promise<SessionRecord | undefined>;
  updateSession(tokenHash: string, patch: Partial<SessionRecord>): Promise<void>;
}

export class InMemoryUserStore implements UserStore {
  private users = new Map<string, AuthUserRecord>();
  private sessions = new Map<string, SessionRecord>();

  add(user: AuthUserRecord): void {
    this.users.set(user.id, { ...user });
  }

  async findByEmail(tenantId: string, email: string) {
    const e = email.trim().toLowerCase();
    return [...this.users.values()].find((u) => u.tenantId === tenantId && u.email.toLowerCase() === e);
  }

  async findById(id: string) {
    return this.users.get(id);
  }

  async update(id: string, patch: Partial<AuthUserRecord>) {
    const u = this.users.get(id);
    if (u) this.users.set(id, { ...u, ...patch });
  }

  async createSession(session: SessionRecord) {
    this.sessions.set(session.tokenHash, { ...session });
  }

  async findSession(tokenHash: string) {
    return this.sessions.get(tokenHash);
  }

  async updateSession(tokenHash: string, patch: Partial<SessionRecord>) {
    const s = this.sessions.get(tokenHash);
    if (s) this.sessions.set(tokenHash, { ...s, ...patch });
  }
}
