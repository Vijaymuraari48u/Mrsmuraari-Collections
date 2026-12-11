import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminCouponsController } from './coupons.controller';
import { BiController, BiKeyGuard } from './bi.controller';
import { MarketingController } from './marketing.controller';

@Module({ controllers: [AdminController, AdminCouponsController, BiController, MarketingController], providers: [BiKeyGuard] })
export class AdminModule {}
