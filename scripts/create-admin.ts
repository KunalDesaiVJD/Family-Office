// Creates (or resets the password of) a Family Admin portal user.
// Run once against the Supabase database:
//   DATABASE_URL="<session pooler URL>" npm run admin:create
// It asks for the email, name and password; the password is typed hidden and
// stored only as a salted scrypt hash. 2FA is set up on the user's first
// sign-in. Nothing is printed or logged except the email.

import { createInterface } from "node:readline";
import { PrismaClient } from "@prisma/client";

import { hashPassword, passwordPolicyError } from "../apps/api/src/auth/password";
import { appendAudit } from "../src/lib/auditChain";

const TENANT_SLUG = process.env.FWOS_TENANT_SLUG ?? "vj-desai-family";

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
let muted = false;
const output = rl as unknown as { _writeToOutput: (s: string) => void };
const write = output._writeToOutput.bind(rl);
output._writeToOutput = (s: string) => write(muted ? "" : s);

/** One shared readline so piped input works too. Hidden answers are not echoed. */
async function ask(question: string, hidden = false): Promise<string> {
  process.stdout.write(question);
  muted = hidden;
  const { value } = await lines.next();
  muted = false;
  if (hidden) process.stdout.write("\n");
  return String(value ?? "").trim();
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const tenant = await prisma.tenant.findUnique({ where: { slug: TENANT_SLUG } });
    if (!tenant) throw new Error(`Tenant "${TENANT_SLUG}" not found. Run the seed first.`);

    const email = (await ask("Email: ")).toLowerCase();
    const name = await ask("Full name: ");
    const password = await ask("Password (hidden): ", true);
    const again = await ask("Repeat password: ", true);
    if (!email || !name) throw new Error("Email and name are required.");
    if (password !== again) throw new Error("Passwords do not match.");
    const policy = passwordPolicyError(password);
    if (policy) throw new Error(policy);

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
    await appendAudit(prisma, {
      tenantId: tenant.id,
      actor: "system",
      action: "ADMIN_CREATED",
      entity: `User · ${email}`,
      detail: "Family Admin created or password reset from the command line",
    });
    console.log(`Family Admin ready: ${email}. Set up 2FA at first sign-in.`);
  } finally {
    rl.close();
    await prisma.$disconnect();
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});
