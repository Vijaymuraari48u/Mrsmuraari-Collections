import { Module } from '@nestjs/common';
import { ShippingModule } from '../shipping/shipping.module';
import { AdminAiController, AiController } from './ai.controller';
import { AssistantService } from './assistant.service';

@Module({ imports: [ShippingModule], controllers: [AiController, AdminAiController], providers: [AssistantService], exports: [AssistantService] })
export class AiModule {}
