import { ForbiddenException, Injectable } from '@nestjs/common';
import { ProPaymentStatus, Role, SubscriptionPlan } from '@prisma/client';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { FREE_FORMATS, PRO_FORMATS } from './data-lab.constants';
import { LabAiService } from './lab-ai.service';
import { LabSettingsService, type LabPlanLimits } from './lab-settings.service';
import { LabClient } from './lab.client';

export interface LabPlan {
  isPro: boolean;
  /** Null without a paid PRO, also for an admin, whose access does not end. */
  expiresAt: string | null;
  limits: LabPlanLimits;
}

type Counter = 'aiCount' | 'runCount';

/** Who may do what: the plan, the limits of the day and the demo. */
@Injectable()
export class LabAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly settings: LabSettingsService,
    private readonly ai: LabAiService,
    private readonly lab: LabClient,
  ) {}

  /** The subscription is read on every request, so PRO starts and ends by itself. */
  async planOf(user: JwtPayloadUser): Promise<LabPlan> {
    const [settings, subscription] = await Promise.all([
      this.settings.get(),
      this.subscriptions.getMyActive(user.id),
    ]);
    const paidUntil =
      subscription?.plan === SubscriptionPlan.PRO
        ? new Date(subscription.expiresAt)
        : null;
    const paid = paidUntil !== null && paidUntil > new Date();
    const isPro = paid || user.role === Role.ADMIN;
    return {
      isPro,
      expiresAt: paid ? paidUntil.toISOString() : null,
      limits: isPro ? settings.pro : settings.free,
    };
  }

  async status(user: JwtPayloadUser) {
    const [plan, settings, usage, files, demo, payment, ai, lab] =
      await Promise.all([
        this.planOf(user),
        this.settings.get(),
        this.prisma.labUsage.findUnique({
          where: { userId_day: { userId: user.id, day: labDay(new Date()) } },
        }),
        this.prisma.labFile.count({
          where: { userId: user.id, isDemo: false },
        }),
        this.prisma.labDemoUse.findUnique({ where: { userId: user.id } }),
        this.prisma.proPayment.findFirst({
          where: { userId: user.id, status: ProPaymentStatus.PENDING },
        }),
        this.ai.isAvailable(),
        this.lab.isUp(),
      ]);
    return {
      ...plan,
      used: {
        ai: usage?.aiCount ?? 0,
        runs: usage?.runCount ?? 0,
        files,
      },
      formats: plan.isPro ? PRO_FORMATS : FREE_FORMATS,
      demoAvailable: !plan.isPro && !demo,
      aiAvailable: ai,
      labAvailable: lab,
      plans: { free: settings.free, pro: settings.pro },
      offer: settings.proPrice
        ? { price: settings.proPrice, days: settings.proDays }
        : null,
      pendingPayment: payment
        ? { amount: payment.amount, createdAt: payment.createdAt.toISOString() }
        : null,
    };
  }

  /** Counts before the work starts, so parallel requests cannot pass the limit. */
  async take(
    userId: string,
    counter: Counter,
    limit: number,
  ): Promise<() => Promise<void>> {
    const day = labDay(new Date());
    await this.prisma.labUsage.upsert({
      where: { userId_day: { userId, day } },
      create: { userId, day },
      update: {},
    });
    const taken = await this.prisma.labUsage.updateMany({
      where: { userId, day, [counter]: { lt: limit } },
      data: { [counter]: { increment: 1 } },
    });
    if (taken.count === 0) {
      throw new ForbiddenException(
        counter === 'aiCount'
          ? ErrorCode.LAB_AI_LIMIT_EXCEEDED
          : ErrorCode.LAB_RUN_LIMIT_EXCEEDED,
      );
    }
    // What the user did not get does not count.
    return async () => {
      await this.prisma.labUsage.updateMany({
        where: { userId, day, [counter]: { gt: 0 } },
        data: { [counter]: { decrement: 1 } },
      });
    };
  }

  async addTokens(userId: string, tokens: number): Promise<void> {
    await this.prisma.labUsage.updateMany({
      where: { userId, day: labDay(new Date()) },
      data: { tokenCount: { increment: Math.max(0, Math.trunc(tokens)) } },
    });
  }

  async takeDemo(userId: string): Promise<() => Promise<void>> {
    const { count } = await this.prisma.labDemoUse.createMany({
      data: { userId },
      skipDuplicates: true,
    });
    if (count === 0) throw new ForbiddenException(ErrorCode.LAB_DEMO_USED);
    return async () => {
      await this.prisma.labDemoUse.deleteMany({ where: { userId } });
    };
  }
}

/** The calendar day in Kazakhstan (UTC+5), as a date column keeps it. */
export function labDay(now: Date): Date {
  const local = new Date(now.getTime() + 5 * 3_600_000);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()),
  );
}
