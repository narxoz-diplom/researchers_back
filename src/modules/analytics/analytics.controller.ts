import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import type { Request } from 'express';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { OptionalUser } from '../../common/decorators/optional-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import {
  DEFAULT_STATS_PERIOD,
  STATS_PERIODS,
  type StatsPeriod,
} from './analytics.constants';
import { AnalyticsService } from './analytics.service';
import { StatsOverviewDto } from './dto/stats-overview.dto';

@ApiTags('analytics')
@Controller('courses')
export class CourseViewsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post(':id/view')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Count an opening of a course page (guests too) for the admin dashboard',
  })
  @ApiResponse({ status: 204, description: 'Counted, or skipped as a repeat' })
  async recordView(
    @Param('id') id: string,
    @OptionalUser() user: JwtPayloadUser | null,
    @Req() req: Request,
  ): Promise<void> {
    await this.analytics.recordCourseView(id, user, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
  }
}

@ApiTags('analytics')
@ApiBearerAuth()
@Controller('admin/stats')
@Roles(Role.ADMIN)
export class AdminStatsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  @ApiOperation({
    summary: 'Signups and course views per day, totals and top courses',
  })
  @ApiQuery({ name: 'days', required: false, enum: [...STATS_PERIODS] })
  @ApiResponse({ status: 200, type: StatsOverviewDto })
  overview(@Query('days') days?: string): Promise<StatsOverviewDto> {
    const period = days === undefined ? DEFAULT_STATS_PERIOD : Number(days);
    if (!(STATS_PERIODS as readonly number[]).includes(period)) {
      throw new BadRequestException(
        `days must be one of ${STATS_PERIODS.join(', ')}`,
      );
    }
    return this.analytics.overview(period as StatsPeriod);
  }
}
