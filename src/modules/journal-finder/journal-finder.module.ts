import { Module } from '@nestjs/common';
import { AiSettingsModule } from '../ai/ai-settings.module';
import { ArticleReviewModule } from '../article-review/article-review.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { AdminJournalDataController } from './admin-journal-data.controller';
import { JournalCatalogService } from './journal-catalog.service';
import { JournalFinderController } from './journal-finder.controller';
import { JournalFinderService } from './journal-finder.service';
import { JournalRegistryService } from './journal-registry.service';
import { JournalSearchService } from './journal-search.service';
import { OpenJournalDataClient } from './open-journal-data.client';

@Module({
  imports: [AiSettingsModule, ArticleReviewModule, SubscriptionsModule],
  controllers: [JournalFinderController, AdminJournalDataController],
  providers: [
    JournalFinderService,
    JournalSearchService,
    JournalCatalogService,
    JournalRegistryService,
    OpenJournalDataClient,
  ],
})
export class JournalFinderModule {}
