import { Module } from '@nestjs/common';
import {
  AdminStatsController,
  CourseViewsController,
} from './analytics.controller';
import { AnalyticsService } from './analytics.service';

@Module({
  controllers: [CourseViewsController, AdminStatsController],
  providers: [AnalyticsService],
})
export class AnalyticsModule {}
