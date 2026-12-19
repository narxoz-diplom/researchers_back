import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { asNumber, asRecord } from '../../common/utils/json-shape';
import { PrismaService } from '../../prisma/prisma.service';
import { UPLOAD_CEILING_MB } from './data-lab.constants';

export interface LabPlanLimits {
  aiPerDay: number;
  runsPerDay: number;
  files: number;
  fileMb: number;
  /** Files and results are deleted after this many days. */
  keepDays: number;
}

export interface LabSettingsData {
  free: LabPlanLimits;
  pro: LabPlanLimits;
  /** In tenge. Until the admin sets it, PRO is not sold on the site. */
  proPrice: number | null;
  proDays: number;
}

const ROW = 'default';

export const DEFAULT_SETTINGS: LabSettingsData = {
  free: { aiPerDay: 3, runsPerDay: 20, files: 1, fileMb: 5, keepDays: 7 },
  pro: { aiPerDay: 100, runsPerDay: 200, files: 20, fileMb: 20, keepDays: 90 },
  proPrice: null,
  proDays: 30,
};

@Injectable()
export class LabSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<LabSettingsData> {
    const row = await this.prisma.labSettings.findUnique({
      where: { id: ROW },
    });
    return toSettings(row?.data);
  }

  async update(data: LabSettingsData): Promise<LabSettingsData> {
    const clean = toSettings(data);
    const json = clean as unknown as Prisma.InputJsonObject;
    await this.prisma.labSettings.upsert({
      where: { id: ROW },
      create: { id: ROW, data: json },
      update: { data: json },
    });
    return clean;
  }
}

/** A field added later gets its default until the admin saves the form again. */
export function toSettings(value: unknown): LabSettingsData {
  const raw = asRecord(value);
  const plan = (name: 'free' | 'pro'): LabPlanLimits => {
    const saved = asRecord(raw[name]);
    const limits = { ...DEFAULT_SETTINGS[name] };
    for (const key of Object.keys(limits) as (keyof LabPlanLimits)[]) {
      const number = asNumber(saved[key]);
      if (number !== null && number >= 0) limits[key] = Math.trunc(number);
    }
    limits.fileMb = Math.min(limits.fileMb, UPLOAD_CEILING_MB);
    limits.keepDays = Math.max(1, limits.keepDays);
    return limits;
  };
  const price = asNumber(raw.proPrice);
  return {
    free: plan('free'),
    pro: plan('pro'),
    proPrice: price !== null && price > 0 ? Math.trunc(price) : null,
    proDays: Math.max(
      1,
      Math.trunc(asNumber(raw.proDays) ?? DEFAULT_SETTINGS.proDays),
    ),
  };
}
