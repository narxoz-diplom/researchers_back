import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ProPaymentStatus, SubscriptionPlan } from '@prisma/client';
import type { JwtPayloadUser } from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { TelegramService } from '../telegram/telegram.service';
import { LabSettingsService } from './lab-settings.service';

const PAGE = 50;

/** PRO by Kaspi QR, like the courses: the user pays and says so, an admin checks and confirms. */
@Injectable()
export class ProPaymentsService {
  private readonly logger = new Logger(ProPaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: LabSettingsService,
    private readonly subscriptions: SubscriptionsService,
    private readonly telegram: TelegramService,
  ) {}

  async declare(user: JwtPayloadUser) {
    const { proPrice, proDays } = await this.settings.get();
    if (!proPrice) throw new ConflictException(ErrorCode.PRO_NOT_ON_SALE);
    const payment = await this.prisma.$transaction(async (tx) => {
      // The user's row is locked, so two clicks make one payment.
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
      const waiting = await tx.proPayment.findFirst({
        where: { userId: user.id, status: ProPaymentStatus.PENDING },
      });
      if (waiting) throw new ConflictException(ErrorCode.PAYMENT_PENDING);
      return tx.proPayment.create({
        data: { userId: user.id, amount: proPrice, days: proDays },
      });
    });
    void this.telegram
      .notifyProPayment({
        email: user.email,
        amount: payment.amount,
        days: payment.days,
        submittedAt: payment.createdAt,
      })
      .catch((error: unknown) =>
        this.logger.warn(
          `Telegram notification failed: ${error instanceof Error ? error.message : 'unknown error'}`,
        ),
      );
    return { amount: payment.amount, createdAt: payment.createdAt };
  }

  async list(status: ProPaymentStatus | undefined, page: number) {
    const where = status ? { status } : {};
    const [rows, total] = await Promise.all([
      this.prisma.proPayment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE,
        take: PAGE,
        include: {
          user: { select: { email: true, fullName: true } },
          reviewedBy: { select: { fullName: true } },
        },
      }),
      this.prisma.proPayment.count({ where }),
    ]);
    return {
      data: rows.map((row) => ({
        id: row.id,
        amount: row.amount,
        days: row.days,
        status: row.status,
        createdAt: row.createdAt,
        reviewedAt: row.reviewedAt,
        email: row.user.email,
        fullName: row.user.fullName,
        reviewedBy: row.reviewedBy?.fullName ?? null,
      })),
      meta: { total, page, pageSize: PAGE },
    };
  }

  /** Opens PRO at once; days left of the current PRO are kept. */
  async confirm(adminId: string, id: string): Promise<void> {
    const payment = await this.review(adminId, id, ProPaymentStatus.CONFIRMED);
    try {
      const current = await this.subscriptions.getMyActive(payment.userId);
      const running =
        current?.plan === SubscriptionPlan.PRO &&
        new Date(current.expiresAt) > new Date();
      if (running) {
        await this.subscriptions.extend(current.id, {
          extraDays: payment.days,
        });
      } else {
        await this.subscriptions.grant(adminId, {
          userId: payment.userId,
          plan: SubscriptionPlan.PRO,
          durationDays: payment.days,
        });
      }
    } catch (error) {
      await this.prisma.proPayment.update({
        where: { id },
        data: {
          status: ProPaymentStatus.PENDING,
          reviewedAt: null,
          reviewedById: null,
        },
      });
      throw error;
    }
  }

  async reject(adminId: string, id: string): Promise<void> {
    await this.review(adminId, id, ProPaymentStatus.REJECTED);
  }

  /** Only a waiting payment can be decided, and only once. */
  private async review(adminId: string, id: string, status: ProPaymentStatus) {
    const changed = await this.prisma.proPayment.updateMany({
      where: { id, status: ProPaymentStatus.PENDING },
      data: { status, reviewedAt: new Date(), reviewedById: adminId },
    });
    if (changed.count === 0) throw new NotFoundException(ErrorCode.NOT_FOUND);
    return this.prisma.proPayment.findUniqueOrThrow({ where: { id } });
  }
}
