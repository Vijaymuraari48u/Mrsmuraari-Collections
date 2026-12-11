import { Global, Module } from '@nestjs/common';
import { AccountController, AdminAuthController, AffiliateAuthController, CustomerAuthController, VendorAuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Global()
@Module({
  controllers: [CustomerAuthController, AccountController, AdminAuthController, VendorAuthController, AffiliateAuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
