import { Module } from '@nestjs/common';
import { AiSettingsModule } from '../ai/ai-settings.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { ArticleReviewController } from './article-review.controller';
import { ArticleReviewService } from './article-review.service';
import { GeminiReviewClient } from './gemini-review.client';

@Module({
  imports: [AiSettingsModule, SubscriptionsModule],
  controllers: [ArticleReviewController],
  providers: [ArticleReviewService, GeminiReviewClient],
  exports: [GeminiReviewClient],
})
export class ArticleReviewModule {}
