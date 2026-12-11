import { Global, Module } from '@nestjs/common';
import { NotificationsController, VoiceAnnouncementsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Global()
@Module({ controllers: [NotificationsController, VoiceAnnouncementsController], providers: [NotificationsService], exports: [NotificationsService] })
export class NotificationsModule {}
