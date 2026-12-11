import { Module } from '@nestjs/common';
import { AdminAffiliatesController, AffiliatePortalController } from './affiliates.controller';
import { AffiliatesService } from './affiliates.service';

@Module({ controllers: [AffiliatePortalController, AdminAffiliatesController], providers: [AffiliatesService], exports: [AffiliatesService] })
export class AffiliatesModule {}
