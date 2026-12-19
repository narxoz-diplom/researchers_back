import { BadRequestException, Injectable } from '@nestjs/common';
import { JournalDataKind, ScopusSourceStatus } from '@prisma/client';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import type { ImportRowsDto, StartImportDto } from './dto/journal-data.dto';
import {
  MIN_SCOPUS_ROWS,
  QUARTILES,
  SCOPUS_LIST_MAX_AGE_MS,
} from './journal-finder.constants';
import type {
  JournalData,
  JournalMetrics,
  ScopusCheck,
} from './journal-finder.types';

export interface ActiveImport {
  id: string;
  label: string;
  asOf: Date;
}

export interface RegistryEntry {
  scopus: ScopusCheck;
  metrics: JournalMetrics;
}

const NO_METRICS: JournalMetrics = {
  quartile: null,
  citeScore: null,
  sjr: null,
  source: null,
  asOf: null,
};

const STATES = {
  [ScopusSourceStatus.ACTIVE]: 'verified',
  [ScopusSourceStatus.INACTIVE]: 'inactive',
  [ScopusSourceStatus.DISCONTINUED]: 'discontinued',
} as const;

/** After a rename the old and the new title can share an ISSN: the living one counts. */
const STATUS_RANK: Record<ScopusSourceStatus, number> = {
  [ScopusSourceStatus.ACTIVE]: 0,
  [ScopusSourceStatus.DISCONTINUED]: 1,
  [ScopusSourceStatus.INACTIVE]: 2,
};

/** Scopus status and quartiles. They come only from files an admin loaded, never from AI. */
@Injectable()
export class JournalRegistryService {
  constructor(private readonly prisma: PrismaService) {}

  /** The Scopus list in force; null when there is none or it is too old to prove anything. */
  async getScopusList(): Promise<ActiveImport | null> {
    const list = await this.getActive(JournalDataKind.SCOPUS);
    return list && !isExpired(list.asOf) ? list : null;
  }

  getActive(kind: JournalDataKind): Promise<ActiveImport | null> {
    return this.prisma.journalDataImport.findFirst({
      where: { kind, isActive: true },
      orderBy: { activatedAt: 'desc' },
      select: { id: true, label: true, asOf: true },
    });
  }

  async lookUp(journals: JournalData[]): Promise<Map<string, RegistryEntry>> {
    const issns = [...new Set(journals.flatMap((journal) => journal.issns))];
    const [scopusList, metricsList] = await Promise.all([
      this.getScopusList(),
      this.getActive(JournalDataKind.METRICS),
    ]);
    const [sources, metrics] = await Promise.all([
      scopusList
        ? this.prisma.scopusSource.findMany({
            where: {
              importId: scopusList.id,
              OR: [{ issn: { in: issns } }, { eissn: { in: issns } }],
            },
          })
        : [],
      metricsList
        ? this.prisma.journalMetric.findMany({
            where: { importId: metricsList.id, issn: { in: issns } },
          })
        : [],
    ]);

    return new Map(
      journals.map(({ id, issns: own }): [string, RegistryEntry] => {
        const source = sources
          .filter(
            ({ issn, eissn }) =>
              (issn !== null && own.includes(issn)) ||
              (eissn !== null && own.includes(eissn)),
          )
          .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status])[0];
        const metric = metrics.find(({ issn }) => own.includes(issn));

        return [
          id,
          {
            scopus: {
              state: !scopusList
                ? 'verification_required'
                : source
                  ? STATES[source.status]
                  : 'not_found',
              sourceId: source?.sourceId ?? null,
              coverage: source?.coverage || null,
              asOf: scopusList?.asOf.toISOString() ?? null,
            },
            metrics:
              metric && metricsList
                ? {
                    quartile:
                      QUARTILES.find((item) => item === metric.quartile) ??
                      null,
                    citeScore: metric.citeScore,
                    sjr: metric.sjr,
                    source: metricsList.label,
                    asOf: metricsList.asOf.toISOString(),
                  }
                : NO_METRICS,
          },
        ];
      }),
    );
  }

  /* Loading a file: start, rows in batches, then switch to it at once. */

  async startImport(dto: StartImportDto): Promise<{ id: string }> {
    // An import that was left halfway is of no use.
    await this.prisma.journalDataImport.deleteMany({
      where: { kind: dto.kind, isActive: false },
    });
    return this.prisma.journalDataImport.create({
      data: { kind: dto.kind, label: dto.label, asOf: new Date(dto.asOf) },
      select: { id: true },
    });
  }

  async addRows(importId: string, dto: ImportRowsDto): Promise<void> {
    const target = await this.prisma.journalDataImport.findUnique({
      where: { id: importId },
      select: { kind: true, isActive: true },
    });
    if (!target || target.isActive) {
      throw new BadRequestException(ErrorCode.JOURNAL_IMPORT_INVALID);
    }
    if (target.kind === JournalDataKind.SCOPUS) {
      await this.prisma.scopusSource.createMany({
        data: (dto.scopus ?? []).map((row) => ({ ...row, importId })),
        skipDuplicates: true,
      });
    } else {
      await this.prisma.journalMetric.createMany({
        data: (dto.metrics ?? []).map((row) => ({ ...row, importId })),
        skipDuplicates: true,
      });
    }
  }

  async finishImport(importId: string): Promise<{ rowCount: number }> {
    const target = await this.prisma.journalDataImport.findUnique({
      where: { id: importId },
      include: { _count: { select: { scopusSources: true, metrics: true } } },
    });
    const rowCount = target
      ? target._count.scopusSources + target._count.metrics
      : 0;
    const needed =
      target?.kind === JournalDataKind.SCOPUS ? MIN_SCOPUS_ROWS : 1;
    if (!target || target.isActive || rowCount < needed) {
      throw new BadRequestException(ErrorCode.JOURNAL_IMPORT_INVALID);
    }
    await this.prisma.$transaction([
      this.prisma.journalDataImport.deleteMany({
        where: { kind: target.kind, id: { not: importId } },
      }),
      this.prisma.journalDataImport.update({
        where: { id: importId },
        data: { isActive: true, activatedAt: new Date() },
      }),
    ]);
    return { rowCount };
  }

  async removeImports(kind: JournalDataKind): Promise<void> {
    await this.prisma.journalDataImport.deleteMany({ where: { kind } });
  }

  /** For the admin page: what is loaded and whether it is still good. */
  async describe(kind: JournalDataKind) {
    const active = await this.prisma.journalDataImport.findFirst({
      where: { kind, isActive: true },
      include: { _count: { select: { scopusSources: true, metrics: true } } },
    });
    return active
      ? {
          label: active.label,
          asOf: active.asOf.toISOString(),
          activatedAt: active.activatedAt?.toISOString() ?? null,
          rowCount: active._count.scopusSources + active._count.metrics,
          isExpired: kind === JournalDataKind.SCOPUS && isExpired(active.asOf),
        }
      : null;
  }
}

function isExpired(asOf: Date): boolean {
  return Date.now() - asOf.getTime() > SCOPUS_LIST_MAX_AGE_MS;
}
