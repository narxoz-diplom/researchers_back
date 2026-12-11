import { ApiProperty } from '@nestjs/swagger';

export class DailySignupsDto {
  @ApiProperty({ example: '2026-12-11', description: 'Local (UTC+5) day' })
  date: string;

  @ApiProperty({ description: 'Accounts created that day' })
  signups: number;

  @ApiProperty({ description: 'All accounts at the end of that day' })
  total: number;
}

export class UserStatsDto {
  @ApiProperty() total: number;
  @ApiProperty({ description: 'Accounts with a confirmed email' })
  verified: number;
  @ApiProperty() subscribers: number;
  @ApiProperty() authors: number;
  @ApiProperty() admins: number;
  @ApiProperty({ description: 'Signups in the selected period' })
  newInPeriod: number;
  @ApiProperty({ description: 'Signups in the period just before it' })
  newInPreviousPeriod: number;
  @ApiProperty({ type: [DailySignupsDto] })
  daily: DailySignupsDto[];
}

export class DailyViewsDto {
  @ApiProperty({ example: '2026-12-11', description: 'Local (UTC+5) day' })
  date: string;

  @ApiProperty({ description: 'Course page opens' })
  views: number;

  @ApiProperty({ description: 'Distinct viewers that day' })
  viewers: number;
}

export class TopCourseDto {
  @ApiProperty() id: string;
  @ApiProperty() title: string;
  @ApiProperty() views: number;
  @ApiProperty() viewers: number;
}

export class ViewStatsDto {
  @ApiProperty({ description: 'Course page opens ever recorded' })
  total: number;
  @ApiProperty() inPeriod: number;
  @ApiProperty() inPreviousPeriod: number;
  @ApiProperty({ description: 'Distinct viewers in the selected period' })
  viewersInPeriod: number;
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'When the first view was recorded; null before any',
  })
  trackingSince: string | null;
  @ApiProperty({ type: [DailyViewsDto] })
  daily: DailyViewsDto[];
  @ApiProperty({ type: [TopCourseDto] })
  topCourses: TopCourseDto[];
}

export class StatsOverviewDto {
  @ApiProperty({ example: 30 }) periodDays: number;
  @ApiProperty({ example: '2026-11-12', description: 'First local day shown' })
  from: string;
  @ApiProperty({ example: '2026-12-11', description: 'Last local day shown' })
  to: string;
  @ApiProperty({ type: UserStatsDto }) users: UserStatsDto;
  @ApiProperty({ type: ViewStatsDto }) views: ViewStatsDto;
}
