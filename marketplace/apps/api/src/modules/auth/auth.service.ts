import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, createHmac, randomBytes, randomInt } from 'crypto';
import { PrismaService } from '../../common/prisma.service';
import { TokenService } from '../../common/auth/token.service';
import { MailService } from '../../common/infra/mail.service';
import { hashPassword, passwordPolicyError, verifyPassword } from '../../common/password';
import { env } from '../../config/env';
import { randomToken, safeEqual } from '../../common/crypto';

const LOCK_WINDOW_MIN = 15;
const MAX_ATTEMPTS = 5;
const ADMIN_LOCK_MIN = 15;

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly tokens: TokenService, private readonly mail: MailService) {}

  // ─────────── Brute-force protection (legacy login_attempts) ───────────

  private async assertNotThrottled(identifier: string, scope: string) {
    const since = new Date(Date.now() - LOCK_WINDOW_MIN * 60_000);
    const n = await this.prisma.loginAttempt.count({ where: { identifier, scope, createdAt: { gte: since } } });
    if (n >= MAX_ATTEMPTS) throw new ForbiddenException(`Too many failed attempts. Please try again in ${LOCK_WINDOW_MIN} minutes.`);
  }
  private recordFailure(identifier: string, scope: string, ip?: string) {
    return this.prisma.loginAttempt.create({ data: { identifier, scope, ipAddress: ip ?? null } });
  }
  private clearFailures(identifier: string, scope: string) {
    return this.prisma.loginAttempt.deleteMany({ where: { identifier, scope } });
  }

  // ─────────── Customers ───────────

  private customerPayload(u: { id: number; name: string; email: string; phone: string | null; emailVerifiedAt: Date | null }) {
    return { token: this.tokens.sign({ typ: 'customer', sub: u.id, email: u.email }),
      user: { id: u.id, name: u.name, email: u.email, phone: u.phone, emailVerified: !!u.emailVerifiedAt } };
  }

  async register(input: { name: string; email: string; password: string; phone?: string; affiliateCode?: string }) {
    const email = String(input.email ?? '').trim().toLowerCase();
    const name = String(input.name ?? '').trim();
    if (name.length < 2) throw new BadRequestException('Please enter your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Please enter a valid email address.');
    const pe = passwordPolicyError(input.password);
    if (pe) throw new BadRequestException(pe);
    if (await this.prisma.user.findUnique({ where: { email } })) throw new BadRequestException('An account with this email already exists. Please sign in.');
    let affiliateId: number | null = null;
    if (input.affiliateCode) {
      const c = await this.prisma.coupon.findFirst({ where: { code: input.affiliateCode.toUpperCase(), affiliateId: { not: null }, isActive: true } });
      affiliateId = c?.affiliateId ?? null;
    }
    const verificationToken = randomToken(24);
    const user = await this.prisma.user.create({ data: { name, email, phone: input.phone?.trim() || null, passwordHash: await hashPassword(input.password),
      verificationToken, affiliateId } });
    await this.sendVerification(user.email, user.name, verificationToken);
    return this.customerPayload(user);
  }

  private async sendVerification(email: string, name: string, token: string) {
    const link = `${env.webUrl}/verify-email/${token}`;
    await this.mail.send({ to: email, subject: 'Verify your email', html: this.mail.layout('Verify your email',
      `<p>Hi ${this.mail.escape(name)},</p><p>Please confirm your email address:</p><p><a href="${link}">Verify email</a></p>`) });
  }

  async login(emailRaw: string, password: string, ip?: string) {
    const email = String(emailRaw ?? '').trim().toLowerCase();
    await this.assertNotThrottled(email, 'customer');
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      await this.recordFailure(email, 'customer', ip);
      throw new UnauthorizedException('Invalid email or password.');
    }
    if (user.status !== 'active') throw new ForbiddenException('Your account is disabled. Please contact support.');
    await this.clearFailures(email, 'customer');
    // Transparently upgrade legacy PHP $2y$ hashes to the current cost.
    if (user.passwordHash?.startsWith('$2y$')) await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });
    return this.customerPayload(user);
  }

  /** Google Identity Services ID-token sign-in. Token is verified with Google before trusting the email. */
  async googleLogin(idToken: string) {
    if (!env.googleClientId) throw new BadRequestException('Google sign-in is not configured.');
    const res = await fetch(`${env.googleTokenInfoUrl}?id_token=${encodeURIComponent(idToken)}`, { signal: AbortSignal.timeout(10_000) });
    const info = (await res.json().catch(() => ({}))) as Record<string, string>;
    if (!res.ok || info.aud !== env.googleClientId || info.email_verified !== 'true' || !info.email) throw new UnauthorizedException('Google sign-in failed.');
    const email = info.email.toLowerCase();
    let user = await this.prisma.user.findFirst({ where: { OR: [{ googleId: info.sub }, { email }] } });
    if (!user) user = await this.prisma.user.create({ data: { name: info.name || email.split('@')[0], email, googleId: info.sub, emailVerifiedAt: new Date() } });
    else if (!user.googleId) user = await this.prisma.user.update({ where: { id: user.id }, data: { googleId: info.sub, emailVerifiedAt: user.emailVerifiedAt ?? new Date() } });
    if (user.status !== 'active') throw new ForbiddenException('Your account is disabled.');
    return this.customerPayload(user);
  }

  async verifyEmail(token: string) {
    const user = await this.prisma.user.findFirst({ where: { verificationToken: token } });
    if (!user) throw new BadRequestException('This verification link is invalid or has already been used.');
    await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date(), verificationToken: null } });
    return { ok: true };
  }

  async resendVerification(userId: number) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.emailVerifiedAt) return { ok: true };
    const t = randomToken(24);
    await this.prisma.user.update({ where: { id: userId }, data: { verificationToken: t } });
    await this.sendVerification(user.email, user.name, t);
    return { ok: true };
  }

  /** Always responds OK so the endpoint cannot be used to discover accounts. */
  async forgotPassword(emailRaw: string) {
    const email = String(emailRaw ?? '').trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user) {
      const token = randomToken(32);
      await this.prisma.user.update({ where: { id: user.id }, data: { resetToken: createHash('sha256').update(token).digest('hex'), resetTokenExpiresAt: new Date(Date.now() + 3600_000) } });
      const link = `${env.webUrl}/reset-password/${token}`;
      await this.mail.send({ to: email, subject: 'Reset your password', html: this.mail.layout('Reset your password',
        `<p>We received a request to reset your password. This link is valid for 1 hour.</p><p><a href="${link}">Reset password</a></p><p>If you did not request this, ignore this email.</p>`) });
    }
    return { ok: true };
  }

  async resetPassword(token: string, password: string) {
    const pe = passwordPolicyError(password);
    if (pe) throw new BadRequestException(pe);
    const hash = createHash('sha256').update(token).digest('hex');
    const user = await this.prisma.user.findFirst({ where: { resetToken: hash, resetTokenExpiresAt: { gt: new Date() } } });
    if (!user) throw new BadRequestException('This reset link is invalid or has expired.');
    await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password), resetToken: null, resetTokenExpiresAt: null } });
    await this.clearFailures(user.email, 'customer');
    return { ok: true };
  }

  async changePassword(userId: number, current: string, next: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.passwordHash && !(await verifyPassword(current, user.passwordHash))) throw new BadRequestException('Current password is incorrect.');
    const pe = passwordPolicyError(next);
    if (pe) throw new BadRequestException(pe);
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next) } });
    return { ok: true };
  }

  // ─────────── Admin staff ───────────

  async adminLogin(emailRaw: string, password: string, ip?: string) {
    const email = String(emailRaw ?? '').trim().toLowerCase();
    await this.assertNotThrottled(email, 'admin');
    const admin = await this.prisma.adminUser.findUnique({ where: { email }, include: { role: true } });
    if (admin?.lockedUntil && admin.lockedUntil > new Date()) throw new ForbiddenException('Account temporarily locked. Try again later.');
    if (!admin || admin.status !== 'active' || !(await verifyPassword(password, admin.passwordHash))) {
      await this.recordFailure(email, 'admin', ip);
      if (admin) {
        const failed = admin.failedAttempts + 1;
        await this.prisma.adminUser.update({ where: { id: admin.id }, data: { failedAttempts: failed,
          lockedUntil: failed >= MAX_ATTEMPTS ? new Date(Date.now() + ADMIN_LOCK_MIN * 60_000) : null } });
      }
      throw new UnauthorizedException('Invalid email or password.');
    }
    await this.clearFailures(email, 'admin');
    await this.prisma.adminUser.update({ where: { id: admin.id }, data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date(),
      ...(admin.passwordHash.startsWith('$2y$') ? { passwordHash: await hashPassword(password) } : {}) } });
    const perms = (admin.role?.permissions as string[] | null) ?? ['*'];
    return { token: this.tokens.sign({ typ: 'admin', sub: admin.id, email: admin.email, perms, storeId: admin.storeId }),
      admin: { id: admin.id, name: admin.name, email: admin.email, role: admin.role?.code ?? 'admin', permissions: perms } };
  }

  async adminForgot(emailRaw: string) {
    const email = String(emailRaw ?? '').trim().toLowerCase();
    const admin = await this.prisma.adminUser.findUnique({ where: { email } });
    if (admin) {
      const token = randomToken(32);
      await this.prisma.adminUser.update({ where: { id: admin.id }, data: { resetToken: createHash('sha256').update(token).digest('hex'), resetTokenExpiresAt: new Date(Date.now() + 3600_000) } });
      await this.mail.send({ to: email, subject: 'Admin password reset', html: this.mail.layout('Admin password reset',
        `<p><a href="${env.webUrl}/admin/reset-password/${token}">Reset your admin password</a> (valid for 1 hour).</p>`) });
    }
    return { ok: true };
  }

  async adminReset(token: string, password: string) {
    const pe = passwordPolicyError(password);
    if (pe) throw new BadRequestException(pe);
    const admin = await this.prisma.adminUser.findFirst({ where: { resetToken: createHash('sha256').update(token).digest('hex'), resetTokenExpiresAt: { gt: new Date() } } });
    if (!admin) throw new BadRequestException('This reset link is invalid or has expired.');
    await this.prisma.adminUser.update({ where: { id: admin.id }, data: { passwordHash: await hashPassword(password), resetToken: null, resetTokenExpiresAt: null, failedAttempts: 0, lockedUntil: null } });
    return { ok: true };
  }

  // ─────────── Vendors ───────────

  /**
   * Seller password reset without extra columns: a signed token carrying the user id, expiry and a
   * fingerprint of the current password hash, so it stops working once the password changes (single use).
   * Signed with a key derived for this purpose only, so it can never be accepted as a session token.
   */
  private vendorResetSig(body: string) { return createHmac('sha256', `${env.jwtSecret}:vendor-password-reset`).update(body).digest('base64url'); }
  private vendorFingerprint(passwordHash: string) { return createHash('sha256').update(passwordHash).digest('base64url').slice(0, 16); }

  async vendorForgot(emailRaw: string) {
    const email = String(emailRaw ?? '').trim().toLowerCase();
    const vu = await this.prisma.vendorUser.findUnique({ where: { email } });
    if (vu && vu.isActive) {
      const body = Buffer.from(JSON.stringify({ u: vu.id, e: Date.now() + 3600_000, f: this.vendorFingerprint(vu.passwordHash) })).toString('base64url');
      const token = `${body}.${this.vendorResetSig(body)}`;
      await this.mail.send({ to: email, subject: 'Reset your seller password', html: this.mail.layout('Reset your seller password',
        `<p>We received a request to reset your MrsMuraari seller password. This link is valid for 1 hour and works once.</p><p><a href="${env.webUrl}/vendor/reset-password/${token}">Reset password</a></p><p>If you did not request this, ignore this email.</p>`) });
    }
    return { ok: true }; // same answer either way, so the endpoint cannot reveal which emails are registered
  }

  async vendorReset(token: string, password: string) {
    const pe = passwordPolicyError(password);
    if (pe) throw new BadRequestException(pe);
    const invalid = new BadRequestException('This reset link is invalid or has expired.');
    const [body, sig] = String(token ?? '').split('.');
    if (!body || !sig || !safeEqual(sig, this.vendorResetSig(body))) throw invalid;
    let p: { u: number; e: number; f: string };
    try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { throw invalid; }
    if (!Number.isInteger(p.u) || !(p.e > Date.now())) throw invalid;
    const vu = await this.prisma.vendorUser.findUnique({ where: { id: p.u } });
    if (!vu || !vu.isActive || !safeEqual(p.f, this.vendorFingerprint(vu.passwordHash))) throw invalid;
    await this.prisma.vendorUser.update({ where: { id: vu.id }, data: { passwordHash: await hashPassword(password) } });
    await this.clearFailures(vu.email, 'vendor');
    return { ok: true };
  }

  async vendorLogin(emailRaw: string, password: string, ip?: string) {
    const email = String(emailRaw ?? '').trim().toLowerCase();
    await this.assertNotThrottled(email, 'vendor');
    const vu = await this.prisma.vendorUser.findUnique({ where: { email }, include: { vendor: true } });
    if (!vu || !vu.isActive || !(await verifyPassword(password, vu.passwordHash))) {
      await this.recordFailure(email, 'vendor', ip);
      throw new UnauthorizedException('Invalid email or password.');
    }
    if (['SUSPENDED', 'REJECTED'].includes(vu.vendor.status)) throw new ForbiddenException(`Your seller account is ${vu.vendor.status.toLowerCase()}.`);
    await this.clearFailures(email, 'vendor');
    await this.prisma.vendorUser.update({ where: { id: vu.id }, data: { lastLoginAt: new Date() } });
    return { token: this.tokens.sign({ typ: 'vendor', sub: vu.id, email: vu.email, vendorId: vu.vendorId, role: vu.role }),
      vendor: { id: vu.vendor.id, name: vu.vendor.displayName, status: vu.vendor.status, kycStatus: vu.vendor.kycStatus }, user: { id: vu.id, name: vu.name, role: vu.role } };
  }

  // ─────────── Affiliates (password or emailed one-time code, as in the legacy portal) ───────────

  async affiliateLogin(emailRaw: string, password: string, ip?: string) {
    const email = String(emailRaw ?? '').trim().toLowerCase();
    await this.assertNotThrottled(email, 'affiliate');
    const a = await this.prisma.affiliate.findUnique({ where: { email } });
    if (!a || !(await verifyPassword(password, a.passwordHash))) {
      await this.recordFailure(email, 'affiliate', ip);
      throw new UnauthorizedException('Invalid email or password.');
    }
    return this.affiliateSession(a);
  }

  private async affiliateSession(a: { id: number; email: string; name: string; status: string }) {
    if (a.status === 'suspended') throw new ForbiddenException('Your affiliate account is suspended.');
    await this.clearFailures(a.email, 'affiliate');
    return { token: this.tokens.sign({ typ: 'affiliate', sub: a.id, email: a.email }), affiliate: { id: a.id, name: a.name, status: a.status } };
  }

  async affiliateRequestOtp(emailRaw: string, ip?: string) {
    const email = String(emailRaw ?? '').trim().toLowerCase();
    const a = await this.prisma.affiliate.findUnique({ where: { email } });
    if (a) {
      const recent = await this.prisma.oneTimeCode.count({ where: { purpose: 'login', subject: `affiliate:${a.id}`, createdAt: { gte: new Date(Date.now() - 60_000) } } });
      if (recent) throw new BadRequestException('Please wait a minute before requesting another code.');
      const code = String(randomInt(100000, 1000000));
      const salt = randomBytes(16).toString('hex');
      await this.prisma.oneTimeCode.create({ data: { purpose: 'login', subject: `affiliate:${a.id}`, email, salt, ip: ip ?? null,
        codeHash: createHash('sha256').update(`${salt}:${code}`).digest('hex'), expiresAt: new Date(Date.now() + 10 * 60_000) } });
      await this.mail.send({ to: email, subject: `Your login code: ${code}`, html: this.mail.layout('Your login code',
        `<p>Use this code to sign in to the affiliate portal:</p><p style="font-size:28px;letter-spacing:6px"><b>${code}</b></p><p>It expires in 10 minutes.</p>`) });
    }
    return { ok: true };
  }

  async affiliateVerifyOtp(emailRaw: string, code: string) {
    const email = String(emailRaw ?? '').trim().toLowerCase();
    const a = await this.prisma.affiliate.findUnique({ where: { email } });
    const otp = a ? await this.prisma.oneTimeCode.findFirst({ where: { purpose: 'login', subject: `affiliate:${a.id}`, usedAt: null, expiresAt: { gt: new Date() } }, orderBy: { id: 'desc' } }) : null;
    if (!a || !otp || otp.attempts >= 5) throw new UnauthorizedException('Invalid or expired code.');
    const ok = safeEqual(createHash('sha256').update(`${otp.salt}:${String(code).trim()}`).digest('hex'), otp.codeHash);
    if (!ok) { await this.prisma.oneTimeCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } }); throw new UnauthorizedException('Invalid or expired code.'); }
    await this.prisma.oneTimeCode.update({ where: { id: otp.id }, data: { usedAt: new Date() } });
    return this.affiliateSession(a);
  }
}
