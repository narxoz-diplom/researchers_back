import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JournalDataKind, Prisma, SubscriptionPlan } from '@prisma/client';
import { ErrorCode } from '../../common/errors/error-codes';
import { startOfUtcMonth } from '../../common/utils/period';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAiSettingsService } from '../ai/platform-ai-settings.service';
import { GeminiReviewClient } from '../article-review/gemini-review.client';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import type { SearchJournalsDto } from './dto/search-journals.dto';
import {
  ADVICE_TIMEOUT_MS,
  FREE_SEARCHES_PER_MONTH,
  MAX_FAVORITES,
  MAX_HISTORY,
} from './journal-finder.constants';
import {
  ADVICE_SCHEMA,
  adviceInstruction,
  advicePrompt,
  toAdvice,
} from './journal-finder.prompts';
import type {
  JournalAdvice,
  JournalData,
  JournalMatch,
  SearchResults,
} from './journal-finder.types';
import { JournalRegistryService } from './journal-registry.service';
import { JournalSearchService } from './journal-search.service';
import { toMatchView, toSearchView, type SearchInput } from './journal-view';

const ADVICE_JOURNALS = 10;

/** Plans, limits, history, favourites and the advisor around the journal search. */
@Injectable()
export class JournalFinderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly aiSettings: PlatformAiSettingsService,
    private readonly gemini: GeminiReviewClient,
    private readonly searcher: JournalSearchService,
    private readonly registry: JournalRegistryService,
  ) {}

  async getStatus(userId: string) {
    const periodStart = startOfUtcMonth(new Date());
    const [isPro, ai, metrics, usage] = await Promise.all([
      this.isPro(userId),
      this.aiSettings.getSubscriberChatSettings(),
      this.registry.getActive(JournalDataKind.METRICS),
      this.prisma.journalSearchUsage.findUnique({
        where: { userId_periodStart: { userId, periodStart } },
        select: { searchCount: true },
      }),
    ]);
    const used = usage?.searchCount ?? 0;
    return {
      isPro,
      limit: isPro ? null : FREE_SEARCHES_PER_MONTH,
      remaining: isPro ? null : Math.max(0, FREE_SEARCHES_PER_MONTH - used),
      aiAvailable: ai.hasApiKey,
      metrics: metrics
        ? { label: metrics.label, asOf: metrics.asOf.toISOString() }
        : null,
    };
  }

  async search(userId: string, dto: SearchJournalsDto) {
    const isPro = await this.isPro(userId);
    const periodStart = startOfUtcMonth(new Date());
    await this.takeOne(userId, periodStart, isPro);

    let results: SearchResults;
    try {
      results = await this.searcher.find(dto);
    } catch (error) {
      // A search that failed does not count.
      await this.prisma.journalSearchUsage.updateMany({
        where: { userId, periodStart, searchCount: { gt: 0 } },
        data: { searchCount: { decrement: 1 } },
      });
      throw error;
    }

    const input: SearchInput & { consent?: boolean } = { ...dto };
    delete input.consent;
    const saved = await this.prisma.journalSearch.create({
      data: { userId, input: toJson(input), results: toJson(results) },
    });
    await this.dropOldSearches(userId);
    return toSearchView(saved, results, isPro);
  }

  async listSearches(userId: string) {
    const rows = await this.prisma.journalSearch.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: MAX_HISTORY,
      select: { id: true, createdAt: true, input: true },
    });
    return rows.map(({ id, createdAt, input }) => {
      const { title, abstract } = input as unknown as SearchInput;
      return {
        id,
        createdAt: createdAt.toISOString(),
        title: title || abstract.slice(0, 120),
      };
    });
  }

  async getSearch(userId: string, id: string) {
    const [row, isPro] = await Promise.all([
      this.findOwnSearch(userId, id),
      this.isPro(userId),
    ]);
    const results = await this.withCurrentStatus(
      row.results as unknown as SearchResults,
    );
    return toSearchView(row, results, isPro);
  }

  async deleteSearch(userId: string, id: string): Promise<void> {
    await this.prisma.journalSearch.deleteMany({ where: { id, userId } });
  }

  /** AI Research Advisor (PRO). The answer stays with the search, so it is paid for once. */
  async advise(userId: string, id: string): Promise<JournalAdvice> {
    if (!(await this.isPro(userId))) {
      throw new ForbiddenException(ErrorCode.PRO_REQUIRED);
    }
    const row = await this.findOwnSearch(userId, id);
    if (row.advice) return row.advice as unknown as JournalAdvice;

    const input = row.input as unknown as SearchInput;
    const { matches } = row.results as unknown as SearchResults;
    const journals = matches.slice(0, ADVICE_JOURNALS);
    const apiKey = await this.aiSettings.getDecryptedSubscriberChatKey();
    const answer =
      apiKey && journals.length > 0
        ? await this.gemini
            .generateJson({
              apiKey,
              systemInstruction: adviceInstruction(input.language),
              prompt: advicePrompt(input, journals),
              schema: ADVICE_SCHEMA,
              timeoutMs: ADVICE_TIMEOUT_MS,
            })
            .catch(() => null)
        : null;
    const advice = answer && toAdvice(answer.data, journals);
    if (!advice) {
      throw new ServiceUnavailableException(
        ErrorCode.JOURNAL_ADVICE_UNAVAILABLE,
      );
    }
    await this.prisma.journalSearch.updateMany({
      where: { id, userId },
      data: { advice: toJson(advice) },
    });
    return advice;
  }

  async listFavorites(userId: string) {
    const [rows, isPro] = await Promise.all([
      this.prisma.favoriteJournal.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        include: { journal: true },
      }),
      this.isPro(userId),
    ]);
    const journals = rows.map(
      ({ journal }) => journal.data as unknown as JournalData,
    );
    // The status is read anew: a saved journal may have left Scopus since.
    const registry = await this.registry.lookUp(journals);
    return rows.flatMap(({ journal: row }, index) => {
      const journal = journals[index];
      const entry = registry.get(journal.id);
      if (!entry) return [];
      return [
        toMatchView(
          {
            journal,
            fetchedAt: row.fetchedAt.toISOString(),
            ...entry,
            score: null,
            reason: null,
            similarWorks: [],
          },
          isPro,
        ),
      ];
    });
  }

  async addFavorite(userId: string, journalId: string): Promise<void> {
    const [journal, count] = await Promise.all([
      this.prisma.journal.findUnique({
        where: { id: journalId },
        select: { id: true },
      }),
      this.prisma.favoriteJournal.count({ where: { userId } }),
    ]);
    if (!journal) throw new NotFoundException(ErrorCode.NOT_FOUND);
    if (count >= MAX_FAVORITES) {
      throw new BadRequestException(ErrorCode.JOURNAL_FAVORITES_FULL);
    }
    await this.prisma.favoriteJournal.createMany({
      data: [{ userId, journalId }],
      skipDuplicates: true,
    });
  }

  async removeFavorite(userId: string, journalId: string): Promise<void> {
    await this.prisma.favoriteJournal.deleteMany({
      where: { userId, journalId },
    });
  }

  /** Counts the search before it runs, so parallel requests cannot pass the limit. */
  private async takeOne(
    userId: string,
    periodStart: Date,
    isPro: boolean,
  ): Promise<void> {
    await this.prisma.journalSearchUsage.upsert({
      where: { userId_periodStart: { userId, periodStart } },
      create: { userId, periodStart },
      update: {},
    });
    const taken = await this.prisma.journalSearchUsage.updateMany({
      where: {
        userId,
        periodStart,
        ...(isPro ? {} : { searchCount: { lt: FREE_SEARCHES_PER_MONTH } }),
      },
      data: { searchCount: { increment: 1 } },
    });
    if (taken.count === 0) {
      throw new ForbiddenException(ErrorCode.JOURNAL_SEARCH_LIMIT_EXCEEDED);
    }
  }

  /** An old search must not call a journal indexed after it left Scopus or the list got old. */
  private async withCurrentStatus(
    results: SearchResults,
  ): Promise<SearchResults> {
    const all = [...results.matches, ...results.warnings];
    const registry = await this.registry.lookUp(
      all.map(({ journal }) => journal),
    );
    const update = (match: JournalMatch): JournalMatch => ({
      ...match,
      ...registry.get(match.journal.id),
    });
    return {
      ...results,
      scopusChecked: [...registry.values()].some(
        ({ scopus }) => scopus.state !== 'verification_required',
      ),
      matches: results.matches.map(update),
      warnings: results.warnings.map(update),
    };
  }

  private async findOwnSearch(userId: string, id: string) {
    const row = await this.prisma.journalSearch.findFirst({
      where: { id, userId },
    });
    if (!row) throw new NotFoundException(ErrorCode.NOT_FOUND);
    return row;
  }

  private async dropOldSearches(userId: string): Promise<void> {
    const old = await this.prisma.journalSearch.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip: MAX_HISTORY,
      select: { id: true },
    });
    if (old.length > 0) {
      await this.prisma.journalSearch.deleteMany({
        where: { id: { in: old.map(({ id }) => id) } },
      });
    }
  }

  private async isPro(userId: string): Promise<boolean> {
    const subscription = await this.subscriptions.getMyActive(userId);
    return subscription?.plan === SubscriptionPlan.PRO;
  }
}

function toJson(value: object): Prisma.InputJsonValue {
  return value;
}
