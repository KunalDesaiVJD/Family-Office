// Creates (or resets the password of) a Family Admin portal user.
// On the office PC: deploy\windows\create-admin.ps1 (install.ps1 runs it once).
// It asks for the email, name and password; the password is typed hidden and
// stored only as a salted scrypt hash. 2FA is set up on the user's first
// sign-in. Nothing is printed or logged except the email. A wrong or
// mismatched password asks again instead of stopping.

import { PrismaClient } from "@prisma/client";

import { hashPassword, passwordPolicyError } from "../apps/api/src/auth/password";
import { appendAudit } from "../src/lib/auditChain";

const TENANT_SLUG = process.env.FWOS_TENANT_SLUG ?? "vj-desai-family";

// Piped input (tests, automation): read every line up front.
let pipedLines: string[] | null = null;
async function pipedLine(): Promise<string> {
  if (!pipedLines) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    pipedLines = Buffer.concat(chunks).toString("utf8").split(/\r?\n/);
  }
  const line = pipedLines.shift();
  if (line === undefined) throw new Error("Input ended before all answers were given.");
  return line;
}

/**
 * Ask one question. In a console, keys are read one by one so the prompt
 * always stays on screen; hidden answers show a * per character.
 */
async function ask(question: string, hidden = false): Promise<string> {
  process.stdout.write(question);
  if (!process.stdin.isTTY) {
    const value = await pipedLine();
    if (hidden) process.stdout.write("\n");
    return value.trim();
  }
  return new Promise((resolve) => {
    let value = "";
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value.trim());
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stdout.write("\b \b");
          }
          continue;
        }
        if (ch < " ") continue;
        value += ch;
        process.stdout.write(hidden ? "*" : ch);
      }
    };
    stdin.on("data", onData);
  });
}

async function askPassword(): Promise<string> {
  for (let attempt = 1; attempt <= 5; attempt++) {
    const password = await ask("Password (hidden, at least 12 characters, letters and numbers): ", true);
    const policy = passwordPolicyError(password);
    if (policy) {
      console.log(`  ${policy} Try again.`);
      continue;
    }
    const again = await ask("Repeat password: ", true);
    if (again !== password) {
      console.log("  The two passwords do not match. Try again.");
      continue;
    }
    return password;
  }
  throw new Error("No valid password after 5 tries. Run the script again.");
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const tenant = await prisma.tenant.findUnique({ where: { slug: TENANT_SLUG } });
    if (!tenant) throw new Error(`Tenant "${TENANT_SLUG}" not found. Run the seed first.`);

    let email = "";
    while (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      email = (await ask("Email: ")).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) console.log("  Enter a valid email address.");
    }
    let name = "";
    while (!name) name = await ask("Full name: ");
    const password = await askPassword();

    const passwordHash = await hashPassword(password);
    const user = await prisma.user.upsert({
      where: { tenantId_email: { tenantId: tenant.id, email } },
      update: { name, roleId: "role_family_admin", status: "ACTIVE" },
      create: { tenantId: tenant.id, email, name, roleId: "role_family_admin", status: "ACTIVE" },
    });
    await prisma.userCredential.upsert({
      where: { userId: user.id },
      // A reset also clears 2FA so the user enrols a fresh authenticator.
      update: { passwordHash, passwordUpdatedAt: new Date(), failedAttempts: 0, lockedUntil: null, totpSecretEnc: null, totpEnabledAt: null },
      create: { tenantId: tenant.id, userId: user.id, passwordHash },
    });
    // The Family Admin may create, approve, modify and cancel orders on every
    // account and segment. Approval rules still apply, and nobody can approve
    // their own order. Other users get narrower grants in the Control Panel.
    const grantId = `grant_admin_${user.id}`;
    await prisma.permissionGrant.upsert({
      where: { id: grantId },
      update: { active: true },
      create: {
        id: grantId,
        tenantId: tenant.id,
        userId: user.id,
        canCreate: true,
        canApprove: true,
        canModify: true,
        canCancel: true,
        active: true,
      },
    });
    await appendAudit(prisma, {
      tenantId: tenant.id,
      actor: "system",
      action: "ADMIN_CREATED",
      entity: `User · ${email}`,
      detail: "Family Admin created or password reset from the command line",
    });
    console.log(`Family Admin ready: ${email}. Set up 2FA at first sign-in.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});
