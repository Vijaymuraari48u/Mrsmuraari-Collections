import { Module } from '@nestjs/common';
import { AdminVendorsController, VendorPortalController } from './vendors.controller';
import { VendorFinanceService } from './vendor-finance.service';

@Module({ controllers: [VendorPortalController, AdminVendorsController], providers: [VendorFinanceService], exports: [VendorFinanceService] })
export class VendorsModule {}
