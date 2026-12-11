import { BadRequestException, Body, Controller, Delete, Get, Ip, NotFoundException, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PrismaService } from '../../common/prisma.service';
import { Auth, CurrentPrincipal, CustomerId } from '../../common/auth/auth.guard';
import { Principal } from '../../common/auth/auth.types';
import { hashPassword, passwordPolicyError, verifyPassword } from '../../common/password';
import { isValidPincode } from '../../common/util';
import { AuthService } from './auth.service';

const STRICT = { default: { limit: 10, ttl: 60_000 } };

@Controller('auth')
export class CustomerAuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register') @Throttle(STRICT)
  register(@Body() b: { name: string; email: string; password: string; phone?: string; affiliateCode?: string }) { return this.auth.register(b); }

  @Post('login') @Throttle(STRICT)
  login(@Body() b: { email: string; password: string }, @Ip() ip: string) { return this.auth.login(b.email, b.password, ip); }

  @Post('google') @Throttle(STRICT)
  google(@Body() b: { credential: string }) { return this.auth.googleLogin(b.credential); }

  @Post('verify-email/:token')
  verify(@Param('token') token: string) { return this.auth.verifyEmail(token); }

  @Post('resend-verification') @Auth('customer') @Throttle({ default: { limit: 3, ttl: 600_000 } })
  resend(@CustomerId() id: number) { return this.auth.resendVerification(id); }

  @Post('forgot-password') @Throttle({ default: { limit: 5, ttl: 600_000 } })
  forgot(@Body() b: { email: string }) { return this.auth.forgotPassword(b.email); }

  @Post('reset-password/:token') @Throttle(STRICT)
  reset(@Param('token') token: string, @Body() b: { password: string }) { return this.auth.resetPassword(token, b.password); }
}

@Controller('account')
@Auth('customer')
export class AccountController {
  constructor(private readonly prisma: PrismaService, private readonly auth: AuthService) {}

  @Get('me')
  async me(@CustomerId() id: number) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, email: true, phone: true, emailVerifiedAt: true, preferredLanguage: true, createdAt: true } });
    return { ...u, emailVerified: !!u.emailVerifiedAt };
  }

  @Put('me')
  update(@CustomerId() id: number, @Body() b: { name?: string; phone?: string; preferredLanguage?: string }) {
    return this.prisma.user.update({ where: { id }, data: { name: b.name?.trim() || undefined, phone: b.phone?.trim(), preferredLanguage: b.preferredLanguage },
      select: { id: true, name: true, email: true, phone: true, preferredLanguage: true } });
  }

  @Post('password')
  password(@CustomerId() id: number, @Body() b: { current: string; next: string }) { return this.auth.changePassword(id, b.current, b.next); }

  @Get('addresses')
  addresses(@CustomerId() userId: number) { return this.prisma.address.findMany({ where: { userId }, orderBy: [{ isDefault: 'desc' }, { id: 'desc' }] }); }

  private addressData(b: any) {
    const pincode = String(b.pincode ?? '').replace(/\D/g, '');
    if (!isValidPincode(pincode)) throw new BadRequestException('Please enter a valid 6-digit Indian PIN code.');
    if (!b.addressLine?.trim() || !b.city?.trim() || !b.state?.trim()) throw new BadRequestException('Address, city and state are required.');
    const recipientName = [b.firstName, b.lastName].filter(Boolean).join(' ').trim() || b.recipientName;
    return { label: b.label || 'Home', firstName: b.firstName ?? null, lastName: b.lastName ?? null, recipientName, company: b.company ?? null,
      addressLine: b.addressLine.trim(), addressLine2: b.addressLine2 ?? null, landmark: b.landmark ?? null, city: b.city.trim(), state: b.state.trim(),
      country: b.country || 'India', pincode, phone: b.phone ?? null };
  }

  @Post('addresses')
  async addAddress(@CustomerId() userId: number, @Body() b: any) {
    const count = await this.prisma.address.count({ where: { userId } });
    if (count >= 20) throw new BadRequestException('You can save up to 20 addresses.');
    if (b.isDefault || count === 0) await this.prisma.address.updateMany({ where: { userId }, data: { isDefault: false } });
    return this.prisma.address.create({ data: { ...this.addressData(b), userId, isDefault: !!b.isDefault || count === 0 } });
  }

  @Put('addresses/:id')
  async editAddress(@CustomerId() userId: number, @Param('id', ParseIntPipe) id: number, @Body() b: any) {
    const a = await this.prisma.address.findFirst({ where: { id, userId } });
    if (!a) throw new NotFoundException();
    if (b.isDefault) await this.prisma.address.updateMany({ where: { userId }, data: { isDefault: false } });
    return this.prisma.address.update({ where: { id }, data: { ...this.addressData(b), isDefault: b.isDefault ?? a.isDefault } });
  }

  @Delete('addresses/:id')
  async deleteAddress(@CustomerId() userId: number, @Param('id', ParseIntPipe) id: number) {
    const r = await this.prisma.address.deleteMany({ where: { id, userId } });
    if (!r.count) throw new NotFoundException();
    return { ok: true };
  }

  @Post('addresses/:id/default')
  async setDefault(@CustomerId() userId: number, @Param('id', ParseIntPipe) id: number) {
    const a = await this.prisma.address.findFirst({ where: { id, userId } });
    if (!a) throw new NotFoundException();
    await this.prisma.$transaction([this.prisma.address.updateMany({ where: { userId }, data: { isDefault: false } }), this.prisma.address.update({ where: { id }, data: { isDefault: true } })]);
    return { ok: true };
  }
}

@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly auth: AuthService, private readonly prisma: PrismaService) {}

  @Post('login') @Throttle(STRICT)
  login(@Body() b: { email: string; password: string }, @Ip() ip: string) { return this.auth.adminLogin(b.email, b.password, ip); }

  @Post('forgot-password') @Throttle({ default: { limit: 5, ttl: 600_000 } })
  forgot(@Body() b: { email: string }) { return this.auth.adminForgot(b.email); }

  @Post('reset-password/:token') @Throttle(STRICT)
  reset(@Param('token') token: string, @Body() b: { password: string }) { return this.auth.adminReset(token, b.password); }

  @Get('me') @Auth('admin')
  async me(@CurrentPrincipal() p: Principal) {
    const a = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: p.sub }, include: { role: true } });
    return { id: a.id, name: a.name, email: a.email, role: a.role?.code ?? 'admin', permissions: (a.role?.permissions as string[]) ?? ['*'], storeId: a.storeId };
  }

  @Put('me') @Auth('admin')
  async updateMe(@CurrentPrincipal() p: Principal, @Body() b: { name?: string; email?: string; currentPassword?: string; newPassword?: string }) {
    const a = await this.prisma.adminUser.findUniqueOrThrow({ where: { id: p.sub } });
    const data: Record<string, unknown> = {};
    if (b.name) data.name = b.name.trim();
    if (b.email && b.email.toLowerCase() !== a.email) {
      if (!(await verifyPassword(b.currentPassword ?? '', a.passwordHash))) throw new BadRequestException('Enter your current password to change the login email.');
      data.email = b.email.trim().toLowerCase();
    }
    if (b.newPassword) {
      if (!(await verifyPassword(b.currentPassword ?? '', a.passwordHash))) throw new BadRequestException('Current password is incorrect.');
      const pe = passwordPolicyError(b.newPassword);
      if (pe) throw new BadRequestException(pe);
      data.passwordHash = await hashPassword(b.newPassword);
    }
    await this.prisma.adminUser.update({ where: { id: a.id }, data });
    return { ok: true };
  }
}

@Controller('vendor/auth')
export class VendorAuthController {
  constructor(private readonly auth: AuthService) {}
  @Post('login') @Throttle(STRICT)
  login(@Body() b: { email: string; password: string }, @Ip() ip: string) { return this.auth.vendorLogin(b.email, b.password, ip); }

  @Post('forgot-password') @Throttle({ default: { limit: 5, ttl: 600_000 } })
  forgot(@Body() b: { email: string }) { return this.auth.vendorForgot(b.email); }

  @Post('reset-password') @Throttle(STRICT)
  reset(@Body() b: { token: string; password: string }) { return this.auth.vendorReset(b.token, b.password); }
}

@Controller('affiliate/auth')
export class AffiliateAuthController {
  constructor(private readonly auth: AuthService) {}
  @Post('login') @Throttle(STRICT)
  login(@Body() b: { email: string; password: string }, @Ip() ip: string) { return this.auth.affiliateLogin(b.email, b.password, ip); }
  @Post('otp/request') @Throttle({ default: { limit: 5, ttl: 600_000 } })
  otp(@Body() b: { email: string }, @Ip() ip: string) { return this.auth.affiliateRequestOtp(b.email, ip); }
  @Post('otp/verify') @Throttle(STRICT)
  verify(@Body() b: { email: string; code: string }) { return this.auth.affiliateVerifyOtp(b.email, b.code); }
}
