import { Global, Module } from '@nestjs/common';
import { SeoApiController, SeoFeedsController } from './seo.controller';
import { SeoService } from './seo.service';

@Global()
@Module({ controllers: [SeoFeedsController, SeoApiController], providers: [SeoService], exports: [SeoService] })
export class SeoModule {}
