import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { JOURNAL_CACHE_MS } from './journal-finder.constants';
import type { JournalData } from './journal-finder.types';
import { OpenJournalDataClient } from './open-journal-data.client';

export interface CachedJournal {
  journal: JournalData;
  fetchedAt: string;
}

/** Journals from the local cache; whatever is missing or a month old is fetched again. */
@Injectable()
export class JournalCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly openData: OpenJournalDataClient,
  ) {}

  async getJournals(ids: string[]): Promise<CachedJournal[]> {
    const rows = await this.prisma.journal.findMany({
      where: { id: { in: ids } },
    });
    const freshAfter = Date.now() - JOURNAL_CACHE_MS;
    const isFresh = (row: { fetchedAt: Date }) =>
      row.fetchedAt.getTime() > freshAfter;
    const known = new Set(rows.map(({ id }) => id));
    const fresh = new Set(rows.filter(isFresh).map(({ id }) => id));
    const missing = ids.filter((id) => !fresh.has(id));

    let fetched: JournalData[] = [];
    if (missing.length > 0) {
      try {
        fetched = await this.openData.getJournals(missing);
      } catch (error) {
        // Old data with its date shown is better than nothing.
        if (rows.length === 0) throw error;
      }
    }

    const now = new Date();
    await this.prisma.journal.createMany({
      data: fetched
        .filter(({ id }) => !known.has(id))
        .map((journal) => toRow(journal, now)),
      skipDuplicates: true,
    });
    // Updated in place: favourites point at these rows.
    await this.prisma.$transaction(
      fetched
        .filter(({ id }) => known.has(id))
        .map((journal) => {
          const { id, ...data } = toRow(journal, now);
          return this.prisma.journal.updateMany({ where: { id }, data });
        }),
    );

    const renewed = new Set(fetched.map(({ id }) => id));
    return [
      ...rows
        .filter(({ id }) => !renewed.has(id))
        .map((row) => ({
          journal: row.data as unknown as JournalData,
          fetchedAt: row.fetchedAt.toISOString(),
        })),
      ...fetched.map((journal) => ({ journal, fetchedAt: now.toISOString() })),
    ];
  }

  /** Adds what DOAJ knows (APC, weeks to publication, links) to open access journals. */
  async addDoaj(items: CachedJournal[]): Promise<void> {
    const wanted = items.filter(
      ({ journal }) => journal.isInDoaj && !journal.doaj,
    );
    if (wanted.length === 0) return;

    const found = await this.openData.getDoaj(
      wanted.flatMap(({ journal }) => journal.issns),
    );
    const changed = wanted.filter(({ journal }) => {
      const issn = journal.issns.find((own) => found.has(own));
      journal.doaj = issn ? (found.get(issn) ?? null) : null;
      return journal.doaj !== null;
    });
    await this.prisma.$transaction(
      changed.map(({ journal }) =>
        this.prisma.journal.updateMany({
          where: { id: journal.id },
          data: { data: toJson(journal) },
        }),
      ),
    );
  }
}

function toRow(journal: JournalData, fetchedAt: Date) {
  return {
    id: journal.id,
    title: journal.title,
    data: toJson(journal),
    fetchedAt,
  };
}

function toJson(journal: JournalData): Prisma.InputJsonValue {
  return journal as unknown as Prisma.InputJsonValue;
}
