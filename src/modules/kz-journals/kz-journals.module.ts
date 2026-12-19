import { Module } from '@nestjs/common';
import { AiSettingsModule } from '../ai/ai-settings.module';
import { ArticleReviewModule } from '../article-review/article-review.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { KzJournalsController } from './kz-journals.controller';
import { KzJournalsService } from './kz-journals.service';

@Module({
  imports: [AiSettingsModule, ArticleReviewModule, SubscriptionsModule],
  controllers: [KzJournalsController],
  providers: [KzJournalsService],
})
export class KzJournalsModule {}
