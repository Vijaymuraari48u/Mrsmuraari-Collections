import { Module } from '@nestjs/common';
import { AdminContentController, PublicContentController } from './cms.controller';

@Module({ controllers: [PublicContentController, AdminContentController] })
export class CmsModule {}
