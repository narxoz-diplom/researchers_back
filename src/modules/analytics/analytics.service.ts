import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CourseStatus, Role } from '@prisma/client';
import { createHash } from 'crypto';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { isCoAuthor } from '../../common/guards/course-editing';
import { PrismaService } from '../../prisma/prisma.service';
import {
  LOCAL_UTC_OFFSET_HOURS,
  TOP_COURSES_LIMIT,
  VIEW_DEDUP_WINDOW_MS,
  type StatsPeriod,
} from './analytics.constants';
import {
  DailySignupsDto,
  DailyViewsDto,
  StatsOverviewDto,
  TopCourseDto,
} from './dto/stats-overview.dto';

const DAY_MS = 24 * 60 * 60_000;
const OFFSET_MS = LOCAL_UTC_OFFSET_HOURS * 60 * 60_000;

export interface ViewerInfo {
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Records one opening of a course page. Unpublished courses, the course's own
   * editors and admins are skipped, and so is a repeat open by the same viewer
   * within the dedup window — the numbers show interest, not page refreshes.
   */
  async recordCourseView(
    courseId: string,
    user: JwtPayloadUser | null,
    viewer: ViewerInfo,
  ): Promise<void> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, status: true, authorId: true },
    });
    if (!course || course.status !== CourseStatus.PUBLISHED) return;

    if (user) {
      if (user.role === Role.ADMIN || course.authorId === user.id) return;
      if (await isCoAuthor(this.prisma, course.id, user.id)) return;
    }

    const viewerKey = user ? `u:${user.id}` : this.guestKey(viewer);
    const recent = await this.prisma.courseView.findFirst({
      where: {
        viewerKey,
        courseId: course.id,
        createdAt: { gte: new Date(Date.now() - VIEW_DEDUP_WINDOW_MS) },
      },
      select: { id: true },
    });
    if (recent) return;

    await this.prisma.courseView.create({
      data: { courseId: course.id, userId: user?.id ?? null, viewerKey },
    });
  }

  async overview(days: StatsPeriod): Promise<StatsOverviewDto> {
    const dayKeys = this.lastLocalDays(days);
    const from = this.localDayStart(dayKeys[0]);
    const previousFrom = new Date(from.getTime() - days * DAY_MS);

    const [users, views] = await Promise.all([
      this.userStats(dayKeys, from, previousFrom),
      this.viewStats(dayKeys, from, previousFrom),
    ]);

    return {
      periodDays: days,
      from: dayKeys[0],
      to: dayKeys[dayKeys.length - 1],
      users,
      views,
    };
  }

  private async userStats(dayKeys: string[], from: Date, previousFrom: Date) {
    const [total, verified, byRole, before, previous, rows] = await Promise.all(
      [
        this.prisma.user.count(),
        this.prisma.user.count({ where: { emailVerified: true } }),
        this.prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
        this.prisma.user.count({ where: { createdAt: { lt: from } } }),
        this.prisma.user.count({
          where: { createdAt: { gte: previousFrom, lt: from } },
        }),
        this.prisma.$queryRaw<{ day: string; count: number }[]>`
          SELECT to_char(("createdAt" + make_interval(hours => ${LOCAL_UTC_OFFSET_HOURS}::int))::date, 'YYYY-MM-DD') AS day,
                 count(*)::int AS count
          FROM "User"
          WHERE "createdAt" >= ${from}
          GROUP BY 1`,
      ],
    );

    const perDay = new Map(rows.map((r) => [r.day, r.count]));
    let running = before;
    const daily: DailySignupsDto[] = dayKeys.map((date) => {
      const signups = perDay.get(date) ?? 0;
      running += signups;
      return { date, signups, total: running };
    });
    const roleCount = (role: Role) =>
      byRole.find((r) => r.role === role)?._count._all ?? 0;

    return {
      total,
      verified,
      subscribers: roleCount(Role.SUBSCRIBER),
      authors: roleCount(Role.AUTHOR),
      admins: roleCount(Role.ADMIN),
      newInPeriod: daily.reduce((sum, d) => sum + d.signups, 0),
      newInPreviousPeriod: previous,
      daily,
    };
  }

  private async viewStats(dayKeys: string[], from: Date, previousFrom: Date) {
    const [total, previous, first, rows, period, top] = await Promise.all([
      this.prisma.courseView.count(),
      this.prisma.courseView.count({
        where: { createdAt: { gte: previousFrom, lt: from } },
      }),
      this.prisma.courseView.findFirst({
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
      this.prisma.$queryRaw<{ day: string; views: number; viewers: number }[]>`
        SELECT to_char(("createdAt" + make_interval(hours => ${LOCAL_UTC_OFFSET_HOURS}::int))::date, 'YYYY-MM-DD') AS day,
               count(*)::int AS views,
               count(DISTINCT "viewerKey")::int AS viewers
        FROM "CourseView"
        WHERE "createdAt" >= ${from}
        GROUP BY 1`,
      this.prisma.$queryRaw<{ views: number; viewers: number }[]>`
        SELECT count(*)::int AS views, count(DISTINCT "viewerKey")::int AS viewers
        FROM "CourseView"
        WHERE "createdAt" >= ${from}`,
      this.prisma.$queryRaw<TopCourseDto[]>`
        SELECT c."id", c."title",
               count(*)::int AS views,
               count(DISTINCT v."viewerKey")::int AS viewers
        FROM "CourseView" v
        JOIN "Course" c ON c."id" = v."courseId"
        WHERE v."createdAt" >= ${from}
        GROUP BY c."id", c."title"
        ORDER BY views DESC, viewers DESC, c."title"
        LIMIT ${TOP_COURSES_LIMIT}`,
    ]);

    const perDay = new Map(rows.map((r) => [r.day, r]));
    const daily: DailyViewsDto[] = dayKeys.map((date) => ({
      date,
      views: perDay.get(date)?.views ?? 0,
      viewers: perDay.get(date)?.viewers ?? 0,
    }));

    return {
      total,
      inPeriod: period[0]?.views ?? 0,
      inPreviousPeriod: previous,
      viewersInPeriod: period[0]?.viewers ?? 0,
      trackingSince: first?.createdAt.toISOString() ?? null,
      daily,
      topCourses: top,
    };
  }

  /** The last `days` local calendar days, oldest first, as YYYY-MM-DD. */
  private lastLocalDays(days: number): string[] {
    const todayLocal = new Date(Date.now() + OFFSET_MS);
    const keys: string[] = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      keys.push(
        new Date(todayLocal.getTime() - i * DAY_MS).toISOString().slice(0, 10),
      );
    }
    return keys;
  }

  /** UTC instant of local midnight for a YYYY-MM-DD local day. */
  private localDayStart(day: string): Date {
    return new Date(new Date(`${day}T00:00:00.000Z`).getTime() - OFFSET_MS);
  }

  /** Guests are told apart by IP and browser, hashed with a server secret. */
  private guestKey({ ip, userAgent }: ViewerInfo): string {
    const secret = this.config.get<string>('JWT_ACCESS_SECRET', '');
    const hash = createHash('sha256')
      .update(`${ip ?? ''}|${userAgent ?? ''}|${secret}`)
      .digest('hex')
      .slice(0, 32);
    return `g:${hash}`;
  }
}
