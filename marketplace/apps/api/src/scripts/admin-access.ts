/**
 * One-off admin access recovery: creates the given admin as a super admin, or,
 * if that email already has an admin account, sets a new password, re-activates
 * it and clears its lock and failed sign-in attempts.
 *
 *   ADMIN_ACCESS_EMAIL     the admin's email
 *   ADMIN_ACCESS_PASSWORD  the new password (same rules as every admin password)
 *
 * Does nothing when either variable is missing, so a build command that still
 * calls it is harmless once the variables are removed. Never prints the password.
 *
 *   npm run admin:access -w apps/api      (after npm run build:api and db:deploy)
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword, passwordPolicyError } from '../common/password';

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_ACCESS_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_ACCESS_PASSWORD ?? '';
  if (!email || !password) {
    console.log('admin-access: ADMIN_ACCESS_EMAIL or ADMIN_ACCESS_PASSWORD not set; nothing to do.');
    return;
  }
  const err = passwordPolicyError(password);
  if (err) throw new Error(`ADMIN_ACCESS_PASSWORD: ${err}`);
  const passwordHash = await hashPassword(password);

  const existing = await prisma.adminUser.findUnique({ where: { email } });
  if (existing) {
    await prisma.adminUser.update({
      where: { id: existing.id },
      data: { passwordHash, status: 'active', failedAttempts: 0, lockedUntil: null, resetToken: null, resetTokenExpiresAt: null },
    });
    console.log(`admin-access: password reset and account unlocked for ${email}`);
  } else {
    const role = await prisma.role.findUnique({ where: { code: 'super_admin' } });
    if (!role) throw new Error('admin-access: the super_admin role is missing. Run "npm run db:seed -w apps/api" first.');
    await prisma.adminUser.create({ data: { name: 'Administrator', email, passwordHash, roleId: role.id } });
    console.log(`admin-access: created super admin ${email}`);
  }
  await prisma.loginAttempt.deleteMany({ where: { identifier: email, scope: 'admin' } });
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
