import { Module } from '@nestjs/common';
import { AdminShippingController, PublicShippingController, ShippingWebhookController } from './shipping.controller';
import { IThinkAdapter, ShiprocketAdapter } from './providers';
import { ShippingService } from './shipping.service';

@Module({
  controllers: [PublicShippingController, ShippingWebhookController, AdminShippingController],
  providers: [ShippingService, ShiprocketAdapter, IThinkAdapter],
  exports: [ShippingService],
})
export class ShippingModule {}
