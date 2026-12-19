import { Injectable } from '@nestjs/common';
import {
  LabStatus,
  ProPaymentStatus,
  SubscriptionPlan,
  SubscriptionStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { labDay } from './lab-access.service';
import { LabStorageService } from './lab-storage.service';
import { LabClient } from './lab.client';

const PAGE = 50;

/** Numbers for the admin. Never the contents: no data, results, questions or topics of users. */
@Injectable()
export class LabAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: LabStorageService,
    private readonly lab: LabClient,
  ) {}

  async stats(days: number) {
    const since = labDay(new Date(Date.now() - (days - 1) * 86_400_000));
    const inPeriod = { day: { gte: since } };
    const [totals, byUser, byDay, kinds, files, proUsers, paid, waiting] =
      await Promise.all([
        this.prisma.labUsage.aggregate({
          where: inPeriod,
          _sum: { aiCount: true, runCount: true, tokenCount: true },
        }),
        this.prisma.labUsage.groupBy({
          by: ['userId'],
          where: inPeriod,
          _sum: { aiCount: true, runCount: true, tokenCount: true },
          orderBy: { _sum: { tokenCount: 'desc' } },
        }),
        this.prisma.labUsage.groupBy({
          by: ['day'],
          where: inPeriod,
          _sum: { aiCount: true, runCount: true },
          _count: { userId: true },
          orderBy: { day: 'asc' },
        }),
        this.prisma.labAnalysis.groupBy({
          by: ['kind', 'status'],
          where: { createdAt: { gte: since } },
          _count: { _all: true },
        }),
        this.prisma.labFile.count(),
        this.prisma.subscription.count({
          where: {
            plan: SubscriptionPlan.PRO,
            status: SubscriptionStatus.ACTIVE,
            expiresAt: { gt: new Date() },
          },
        }),
        this.prisma.proPayment.aggregate({
          where: {
            status: ProPaymentStatus.CONFIRMED,
            reviewedAt: { gte: since },
          },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        this.prisma.proPayment.count({
          where: { status: ProPaymentStatus.PENDING },
        }),
      ]);
    const top = byUser.slice(0, 50);
    const users = await this.prisma.user.findMany({
      where: { id: { in: top.map((u) => u.userId) } },
      select: {
        id: true,
        email: true,
        fullName: true,
        _count: { select: { labFiles: true } },
        subscriptions: {
          where: {
            plan: SubscriptionPlan.PRO,
            status: SubscriptionStatus.ACTIVE,
            expiresAt: { gt: new Date() },
          },
          select: { expiresAt: true },
          take: 1,
        },
      },
    });
    const people = new Map(users.map((u) => [u.id, u]));
    const counts = new Map<string, { done: number; failed: number }>();
    for (const row of kinds) {
      const item = counts.get(row.kind) ?? { done: 0, failed: 0 };
      if (row.status === LabStatus.DONE) item.done += row._count._all;
      if (row.status === LabStatus.FAILED) item.failed += row._count._all;
      counts.set(row.kind, item);
    }
    return {
      labAvailable: await this.lab.isUp(),
      totals: {
        users: byUser.length,
        runs: totals._sum.runCount ?? 0,
        aiRequests: totals._sum.aiCount ?? 0,
        tokens: totals._sum.tokenCount ?? 0,
        files,
        storageBytes: await this.storage.usedBytes(),
        proUsers,
        paidAmount: paid._sum.amount ?? 0,
        paidCount: paid._count._all,
        pendingPayments: waiting,
      },
      days: byDay.map((row) => ({
        day: row.day.toISOString().slice(0, 10),
        users: row._count.userId,
        runs: row._sum.runCount ?? 0,
        aiRequests: row._sum.aiCount ?? 0,
      })),
      kinds: [...counts]
        .map(([kind, count]) => ({ kind, ...count }))
        .sort((a, b) => b.done + b.failed - a.done - a.failed),
      users: top.map((row) => {
        const user = people.get(row.userId);
        return {
          id: row.userId,
          email: user?.email ?? '',
          fullName: user?.fullName ?? '',
          proUntil: user?.subscriptions[0]?.expiresAt ?? null,
          files: user?._count.labFiles ?? 0,
          runs: row._sum.runCount ?? 0,
          aiRequests: row._sum.aiCount ?? 0,
          tokens: row._sum.tokenCount ?? 0,
        };
      }),
    };
  }

  async history(page: number) {
    const [rows, total] = await Promise.all([
      this.prisma.labAnalysis.findMany({
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE,
        take: PAGE,
        select: {
          id: true,
          kind: true,
          status: true,
          isDemo: true,
          createdAt: true,
          finishedAt: true,
          user: { select: { email: true } },
        },
      }),
      this.prisma.labAnalysis.count(),
    ]);
    return {
      data: rows.map(({ user, finishedAt, createdAt, ...row }) => ({
        ...row,
        email: user.email,
        createdAt,
        seconds: finishedAt
          ? Math.round((finishedAt.getTime() - createdAt.getTime()) / 1000)
          : null,
      })),
      meta: { total, page, pageSize: PAGE },
    };
  }
}
