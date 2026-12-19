import type { PrismaService } from '../../prisma/prisma.service';
import type { SubscriptionsService } from '../subscriptions/subscriptions.service';
import type { TelegramService } from '../telegram/telegram.service';
import type { LabSettingsService } from './lab-settings.service';
import { ProPaymentsService } from './pro-payments.service';

function setup(current: unknown = null, changed = 1) {
  const payment = { id: 'pay', userId: 'u1', amount: 9900, days: 30 };
  const prisma = {
    proPayment: {
      updateMany: jest.fn().mockResolvedValue({ count: changed }),
      update: jest.fn().mockResolvedValue(payment),
      findUniqueOrThrow: jest.fn().mockResolvedValue(payment),
    },
  };
  const subscriptions = {
    getMyActive: jest.fn().mockResolvedValue(current),
    grant: jest.fn().mockResolvedValue({}),
    extend: jest.fn().mockResolvedValue({}),
  };
  const service = new ProPaymentsService(
    prisma as unknown as PrismaService,
    {} as LabSettingsService,
    subscriptions as unknown as SubscriptionsService,
    {} as TelegramService,
  );
  return { service, prisma, subscriptions };
}

describe('ProPaymentsService', () => {
  it('opens PRO when the money is confirmed', async () => {
    const { service, subscriptions } = setup();
    await service.confirm('admin', 'pay');
    expect(subscriptions.grant).toHaveBeenCalledWith('admin', {
      userId: 'u1',
      plan: 'PRO',
      durationDays: 30,
    });
  });

  it('adds the days to a PRO that is still running', async () => {
    const { service, subscriptions } = setup({
      id: 's1',
      plan: 'PRO',
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    await service.confirm('admin', 'pay');
    expect(subscriptions.extend).toHaveBeenCalledWith('s1', { extraDays: 30 });
    expect(subscriptions.grant).not.toHaveBeenCalled();
  });

  it('does not count one payment twice', async () => {
    const { service, subscriptions } = setup(null, 0);
    await expect(service.confirm('admin', 'pay')).rejects.toThrow('NOT_FOUND');
    expect(subscriptions.grant).not.toHaveBeenCalled();
  });

  it('puts the payment back in the queue when PRO could not be opened', async () => {
    const { service, subscriptions, prisma } = setup();
    subscriptions.grant.mockRejectedValue(new Error('db'));
    await expect(service.confirm('admin', 'pay')).rejects.toThrow('db');
    expect(prisma.proPayment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PENDING' }) as unknown,
      }),
    );
  });
});
