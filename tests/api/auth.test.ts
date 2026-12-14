import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import { hashPassword, passwordPolicyError, verifyPassword } from "../../apps/api/src/auth/password";
import { base32Decode, base32Encode, generateTotpSecret, totpAt, verifyTotp } from "../../apps/api/src/auth/totp";
import { open, seal } from "../../apps/api/src/auth/secretBox";
import { AuthService, LOCKOUT_MS, MAX_FAILED_ATTEMPTS } from "../../apps/api/src/auth/authService";
import { InMemoryUserStore } from "../../apps/api/src/auth/userStore";

describe("password hashing", () => {
  it("verifies the right password and rejects the wrong one", async () => {
    const hash = await hashPassword("correct horse 42");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(hash).not.toContain("correct horse");
    expect(await verifyPassword("correct horse 42", hash)).toBe(true);
    expect(await verifyPassword("wrong horse 42", hash)).toBe(false);
  });

  it("enforces the password policy", () => {
    expect(passwordPolicyError("short1")).not.toBeNull();
    expect(passwordPolicyError("onlyletterslong")).not.toBeNull();
    expect(passwordPolicyError("letters and 123")).toBeNull();
  });
});

describe("TOTP", () => {
  // RFC 6238 test vector: ASCII "12345678901234567890", SHA-1, T = 59s -> 94287082 (8 digits).
  it("matches the RFC 6238 vector (last 6 digits)", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(totpAt(secret, 59_000)).toBe("287082");
    expect(totpAt(secret, 1_111_111_109_000)).toBe("081804");
  });

  it("round-trips base32", () => {
    const buf = randomBytes(20);
    expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
  });

  it("accepts one step of drift and rejects older codes", () => {
    const secret = generateTotpSecret();
    const now = 1_700_000_000_000;
    expect(verifyTotp(secret, totpAt(secret, now), now)).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, now - 30_000), now)).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, now - 120_000), now)).toBe(false);
    expect(verifyTotp(secret, "abc123", now)).toBe(false);
  });
});

describe("secret sealing", () => {
  it("round-trips and detects tampering", () => {
    const key = randomBytes(32);
    const sealed = seal("SEED", key);
    expect(sealed).not.toContain("SEED");
    expect(open(sealed, key)).toBe("SEED");
    const parts = sealed.split(".");
    parts[3] = Buffer.from("XXXX").toString("base64");
    expect(() => open(parts.join("."), key)).toThrow();
    expect(() => open(sealed, randomBytes(32))).toThrow();
  });
});

describe("AuthService", () => {
  const key = randomBytes(32);

  async function setup() {
    let clock = 1_700_000_000_000;
    const store = new InMemoryUserStore();
    store.add({
      id: "usr_1",
      tenantId: "tnt_1",
      email: "member@example.com",
      name: "Member",
      role: "trader",
      active: true,
      passwordHash: await hashPassword("a long password 1"),
      totpSecretEnc: null,
      totpConfirmed: false,
      failedAttempts: 0,
      lockedUntil: null,
    });
    const service = new AuthService(store, key, () => clock);
    return { store, service, tick: (ms: number) => (clock += ms), now: () => clock };
  }

  it("requires enrolment, then a valid code, before a full session exists", async () => {
    const { service, now } = await setup();
    const login = await service.login("tnt_1", "member@example.com", "a long password 1");
    expect(login).toMatchObject({ ok: true, next: "enrol_mfa" });
    if (!login.ok) return;

    // A password-only session is not a signed-in user.
    expect(await service.authenticate(login.token)).toBeNull();

    const enrol = await service.beginEnrolment(login.token);
    expect(enrol?.uri).toContain("otpauth://totp/");
    const result = await service.verifyMfa(login.token, totpAt(enrol!.secret, now()));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(await service.authenticate(result.token)).toMatchObject({ id: "usr_1" });
    // The pending token was rotated away.
    expect(await service.verifyMfa(login.token, totpAt(enrol!.secret, now()))).toMatchObject({ ok: false });

    await service.logout(result.token);
    expect(await service.authenticate(result.token)).toBeNull();
  });

  it("restarts an abandoned 2FA set-up, and asks only for a code once confirmed", async () => {
    const { service, now } = await setup();
    const first = await service.login("tnt_1", "member@example.com", "a long password 1");
    if (!first.ok) throw new Error("login failed");
    const abandoned = await service.beginEnrolment(first.token);

    // Never confirmed: the next sign-in shows set-up again with a new seed.
    const second = await service.login("tnt_1", "member@example.com", "a long password 1");
    expect(second).toMatchObject({ ok: true, next: "enrol_mfa" });
    if (!second.ok) return;
    const enrol = await service.beginEnrolment(second.token);
    expect(enrol!.secret).not.toBe(abandoned!.secret);
    expect((await service.verifyMfa(second.token, totpAt(enrol!.secret, now()))).ok).toBe(true);

    // Confirmed: later sign-ins ask for a code and cannot re-enrol.
    const third = await service.login("tnt_1", "member@example.com", "a long password 1");
    expect(third).toMatchObject({ ok: true, next: "verify_mfa" });
    if (!third.ok) return;
    expect(await service.beginEnrolment(third.token)).toBeNull();
  });

  it("stores the 2FA seed only in sealed form", async () => {
    const { service, store } = await setup();
    const login = await service.login("tnt_1", "member@example.com", "a long password 1");
    if (!login.ok) throw new Error("login failed");
    const enrol = await service.beginEnrolment(login.token);
    const user = await store.findById("usr_1");
    expect(user?.totpSecretEnc).toBeTruthy();
    expect(user?.totpSecretEnc).not.toContain(enrol!.secret);
  });

  it("locks the account after repeated failures and unlocks after the lockout", async () => {
    const { service, tick } = await setup();
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      expect(await service.login("tnt_1", "member@example.com", "wrong password 1")).toMatchObject({ ok: false });
    }
    expect(await service.login("tnt_1", "member@example.com", "a long password 1")).toMatchObject({ ok: false, reason: "locked" });
    tick(LOCKOUT_MS + 1);
    expect(await service.login("tnt_1", "member@example.com", "a long password 1")).toMatchObject({ ok: true });
  });

  it("does not leak whether an email exists and respects tenant boundaries", async () => {
    const { service } = await setup();
    expect(await service.login("tnt_1", "nobody@example.com", "x")).toMatchObject({ ok: false, reason: "invalid_credentials" });
    expect(await service.login("tnt_2", "member@example.com", "a long password 1")).toMatchObject({ ok: false, reason: "invalid_credentials" });
  });

  it("expires a pending 2FA session after five minutes", async () => {
    const { service, tick, now } = await setup();
    const login = await service.login("tnt_1", "member@example.com", "a long password 1");
    if (!login.ok) throw new Error("login failed");
    const enrol = await service.beginEnrolment(login.token);
    tick(5 * 60 * 1000 + 1);
    expect(await service.verifyMfa(login.token, totpAt(enrol!.secret, now()))).toMatchObject({ ok: false, reason: "invalid_session" });
  });
});
