import { Module } from '@nestjs/common';
import { TelegramModule } from '../telegram/telegram.module';
import {
  AdminResearchRequestsController,
  ResearchRequestsController,
} from './research-requests.controller';
import { ResearchRequestsService } from './research-requests.service';

@Module({
  imports: [TelegramModule],
  controllers: [ResearchRequestsController, AdminResearchRequestsController],
  providers: [ResearchRequestsService],
})
export class ResearchRequestsModule {}
