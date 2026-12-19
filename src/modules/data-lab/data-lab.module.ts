import { Module } from '@nestjs/common';
import { AiSettingsModule } from '../ai/ai-settings.module';
import { ArticleReviewModule } from '../article-review/article-review.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { TelegramModule } from '../telegram/telegram.module';
import { AdminDataLabController } from './admin-data-lab.controller';
import { DataLabController } from './data-lab.controller';
import { DataLabCron } from './data-lab.cron';
import { DataLabService } from './data-lab.service';
import { LabAccessService } from './lab-access.service';
import { LabAdminService } from './lab-admin.service';
import { LabAiService } from './lab-ai.service';
import { LabSettingsService } from './lab-settings.service';
import { LabStorageService } from './lab-storage.service';
import { LabClient } from './lab.client';
import { ProPaymentsService } from './pro-payments.service';

@Module({
  imports: [
    AiSettingsModule,
    ArticleReviewModule,
    SubscriptionsModule,
    TelegramModule,
  ],
  controllers: [DataLabController, AdminDataLabController],
  providers: [
    DataLabCron,
    DataLabService,
    LabAccessService,
    LabAdminService,
    LabAiService,
    LabClient,
    LabSettingsService,
    LabStorageService,
    ProPaymentsService,
  ],
})
export class DataLabModule {}
