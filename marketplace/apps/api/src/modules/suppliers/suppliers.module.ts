import { Module } from '@nestjs/common';
import { AdminSuppliersController, SupplierWebhookController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';

@Module({ controllers: [AdminSuppliersController, SupplierWebhookController], providers: [SuppliersService], exports: [SuppliersService] })
export class SuppliersModule {}
