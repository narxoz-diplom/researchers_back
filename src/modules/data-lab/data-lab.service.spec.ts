import type { LabFile } from '@prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { checkParams, DataLabService } from './data-lab.service';
import type { LabRunDto } from './dto/data-lab.dto';
import type { LabAccessService } from './lab-access.service';
import type { LabAiService } from './lab-ai.service';
import { DEFAULT_SETTINGS } from './lab-settings.service';
import type { LabStorageService } from './lab-storage.service';
import type { LabClient } from './lab.client';

const user = { id: 'u1', email: 'a@b.c', role: 'STUDENT' } as never;
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

function setup(options: { isPro?: boolean; isDemo?: boolean } = {}) {
  const refunds = {
    run: jest.fn().mockResolvedValue(undefined),
    demo: jest.fn().mockResolvedValue(undefined),
  };
  const file = {
    id: 'f1',
    userId: 'u1',
    projectId: 'p1',
    suffix: 'csv',
    isDemo: options.isDemo ?? false,
    isText: false,
    expiresAt: new Date(Date.now() + 60_000),
  };
  const now = new Date();
  const row = { id: 'a1', projectId: 'p1', createdAt: now, expiresAt: now };
  const prisma = {
    labProject: {
      findFirst: jest.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(
          where.userId === 'u1' ? { id: 'p1', userId: 'u1' } : null,
        ),
      ),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    labFile: { findFirst: jest.fn().mockResolvedValue(file) },
    labAnalysis: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue(row),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const access = {
    planOf: jest.fn().mockResolvedValue({
      isPro: options.isPro ?? false,
      expiresAt: null,
      limits: DEFAULT_SETTINGS[options.isPro ? 'pro' : 'free'],
    }),
    take: jest.fn().mockResolvedValue(refunds.run),
    takeDemo: jest.fn().mockResolvedValue(refunds.demo),
  };
  const storage = {
    get: jest.fn().mockResolvedValue(Buffer.from('a,b')),
    putJson: jest.fn().mockResolvedValue('key'),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  const lab = { run: jest.fn().mockResolvedValue({ title: 'T' }) };
  const service = new DataLabService(
    prisma as unknown as PrismaService,
    access as unknown as LabAccessService,
    storage as unknown as LabStorageService,
    lab as unknown as LabClient,
    {} as LabAiService,
  );
  const run = (kind: LabRunDto['kind'], params = {}) =>
    service.run(user, 'p1', { fileId: 'f1', kind, params, lang: 'kk' });
  return { service, prisma, access, lab, refunds, run };
}

describe('DataLabService', () => {
  it('runs a basic analysis for FREE and saves the result', async () => {
    const { run, prisma, access } = setup();
    await run('correlation', { columns: ['a', 'b'] });
    await tick();
    expect(access.takeDemo).not.toHaveBeenCalled();
    expect(prisma.labAnalysis.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'DONE',
          resultKey: 'key',
        }) as unknown,
      }),
    );
  });

  it.each(['regression', 'pls', 'python', 'transform', 'anova'] as const)(
    'keeps %s on own data for PRO',
    async (kind) => {
      const { run, access } = setup();
      await expect(run(kind, { code: 'x' })).rejects.toThrow('PRO_REQUIRED');
      expect(access.take).not.toHaveBeenCalled();
    },
  );

  it('gives FREE one advanced analysis of the sample, but no code', async () => {
    const { run, access } = setup({ isDemo: true });
    await run('pls');
    expect(access.takeDemo).toHaveBeenCalledWith('u1');
    await expect(run('python', { code: 'x' })).rejects.toThrow('PRO_REQUIRED');
  });

  it('gives the attempt back when the calculation failed', async () => {
    const { run, lab, refunds, prisma } = setup({ isDemo: true });
    lab.run.mockRejectedValue(new Error('secret detail'));
    await run('anova');
    await tick();
    expect(refunds.run).toHaveBeenCalledTimes(1);
    expect(refunds.demo).toHaveBeenCalledTimes(1);
    expect(prisma.labAnalysis.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'FAILED',
          error: 'LAB_FAILED',
        }) as unknown,
      }),
    );
  });

  it('asks for consent before interviews go to AI', () => {
    const file = { isText: true } as LabFile;
    const dto = { kind: 'qualitative', params: {} } as LabRunDto;
    expect(() => checkParams(dto, file)).toThrow('LAB_CONSENT_REQUIRED');
    expect(() => checkParams({ ...dto, consent: true }, file)).not.toThrow();
    expect(() => checkParams({ ...dto, kind: 'ttest' }, file)).toThrow(
      'LAB_TABLE_REQUIRED',
    );
  });
});
