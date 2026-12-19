import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { STALE_AFTER_MS } from './data-lab.constants';
import { DataLabService } from './data-lab.service';

@Injectable()
export class DataLabCron implements OnApplicationBootstrap {
  private readonly logger = new Logger(DataLabCron.name);

  constructor(private readonly service: DataLabService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.service
      .failStale(new Date())
      .catch(() => this.logger.warn('Could not close the interrupted runs'));
  }

  @Cron(CronExpression.EVERY_HOUR)
  async cleanUp(): Promise<void> {
    await this.service.failStale(new Date(Date.now() - STALE_AFTER_MS));
    const count = await this.service.removeExpired();
    if (count > 0)
      this.logger.log(`Deleted ${count} expired file(s)/result(s)`);
  }
}
