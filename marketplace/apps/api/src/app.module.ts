import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AccountThrottlerGuard } from './common/auth/throttler.guard';
import { PrismaModule } from './common/prisma.service';
import { TokenModule } from './common/auth/token.service';
import { SettingsModule } from './common/settings.service';
import { AuditModule } from './common/audit.service';
import { EventsModule } from './common/events';
import { JobsModule } from './common/infra/jobs.service';
import { StorageModule } from './common/infra/storage.service';
import { MailModule } from './common/infra/mail.service';
import { RealtimeModule } from './common/infra/realtime.gateway';
import { SearchModule } from './modules/search/search.module';
import { StoresModule } from './modules/stores/stores.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { OrdersModule } from './modules/orders/orders.module';
import { AuthModule } from './modules/auth/auth.module';
import { AffiliatesModule } from './modules/affiliates/affiliates.module';
import { VendorsModule } from './modules/vendors/vendors.module';
import { ShippingModule } from './modules/shipping/shipping.module';
import { SuppliersModule } from './modules/suppliers/suppliers.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { CmsModule } from './modules/cms/cms.module';
import { SeoModule } from './modules/seo/seo.module';
import { OpenAiModule } from './modules/ai/openai.client';
import { AiModule } from './modules/ai/ai.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AdminModule } from './modules/admin/admin.module';

@Controller()
class HealthController {
  @Get('health') health() { return { ok: true, time: new Date().toISOString() }; }
}

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    PrismaModule, TokenModule, SettingsModule, AuditModule, EventsModule, JobsModule, StorageModule, MailModule, RealtimeModule,
    SearchModule, StoresModule, CatalogModule, OrdersModule, AuthModule, AffiliatesModule, VendorsModule, ShippingModule, SuppliersModule, ReviewsModule, CmsModule, SeoModule, OpenAiModule, AiModule, NotificationsModule, AdminModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: AccountThrottlerGuard }],
})
export class AppModule {}
