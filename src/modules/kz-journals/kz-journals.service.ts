import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, SubscriptionPlan } from '@prisma/client';
import { ErrorCode } from '../../common/errors/error-codes';
import { startOfUtcMonth } from '../../common/utils/period';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAiSettingsService } from '../ai/platform-ai-settings.service';
import { GeminiReviewClient } from '../article-review/gemini-review.client';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import { KZ_JOURNALS, KZ_LIST_DATES } from './data/kz-journals.data';
import type {
  KzSearchInput,
  SearchKzJournalsDto,
} from './dto/search-kz-journals.dto';
import {
  candidatesFor,
  findJournal,
  toJournalView,
  toMatchViews,
} from './kz-journal-list';
import {
  FREE_RESULTS,
  FREE_SEARCHES_PER_MONTH,
  MAX_FAVORITES,
  MAX_HISTORY,
  SELECT_TIMEOUT_MS,
} from './kz-journals.constants';
import {
  SELECT_SCHEMA,
  selectInstruction,
  selectPrompt,
  toMatches,
} from './kz-journals.prompts';
import type { KzMatch } from './kz-journals.types';

/** The official list of Kazakhstani journals and the AI selection from it. */
@Injectable()
export class KzJournalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly aiSettings: PlatformAiSettingsService,
    private readonly gemini: GeminiReviewClient,
  ) {}

  getCatalog() {
    const now = new Date();
    return {
      ...KZ_LIST_DATES,
      journals: KZ_JOURNALS.map((journal) => toJournalView(journal, now)),
    };
  }

  async getStatus(userId: string) {
    const periodStart = startOfUtcMonth(new Date());
    const [isPro, ai, usage] = await Promise.all([
      this.isPro(userId),
      this.aiSettings.getSubscriberChatSettings(),
      this.prisma.kzJournalSearchUsage.findUnique({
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
    };
  }

  async search(userId: string, dto: SearchKzJournalsDto) {
    const isPro = await this.isPro(userId);
    const periodStart = startOfUtcMonth(new Date());
    await this.takeOne(userId, periodStart, isPro);

    let matches: KzMatch[];
    try {
      matches = await this.select(dto);
    } catch (error) {
      // A search that failed does not count.
      await this.prisma.kzJournalSearchUsage.updateMany({
        where: { userId, periodStart, searchCount: { gt: 0 } },
        data: { searchCount: { decrement: 1 } },
      });
      throw error;
    }

    const input: KzSearchInput & { consent?: boolean } = { ...dto };
    delete input.consent;
    const saved = await this.prisma.kzJournalSearch.create({
      data: { userId, input: toJson(input), results: toJson(matches) },
    });
    await this.dropOldSearches(userId);
    return toSearchView(saved, isPro);
  }

  async listSearches(userId: string) {
    const rows = await this.prisma.kzJournalSearch.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: MAX_HISTORY,
      select: { id: true, createdAt: true, input: true },
    });
    return rows.map(({ id, createdAt, input }) => {
      const { title, abstract } = input as unknown as KzSearchInput;
      return {
        id,
        createdAt: createdAt.toISOString(),
        title: title || abstract.slice(0, 120),
      };
    });
  }

  async getSearch(userId: string, id: string) {
    const [row, isPro] = await Promise.all([
      this.prisma.kzJournalSearch.findFirst({ where: { id, userId } }),
      this.isPro(userId),
    ]);
    if (!row) throw new NotFoundException(ErrorCode.NOT_FOUND);
    return toSearchView(row, isPro);
  }

  async deleteSearch(userId: string, id: string): Promise<void> {
    await this.prisma.kzJournalSearch.deleteMany({ where: { id, userId } });
  }

  async listFavorites(userId: string): Promise<string[]> {
    const rows = await this.prisma.favoriteKzJournal.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { journalId: true },
    });
    return rows
      .map(({ journalId }) => journalId)
      .filter((id) => findJournal(id));
  }

  async addFavorite(userId: string, journalId: string): Promise<void> {
    if (!findJournal(journalId)) {
      throw new NotFoundException(ErrorCode.NOT_FOUND);
    }
    const count = await this.prisma.favoriteKzJournal.count({
      where: { userId },
    });
    if (count >= MAX_FAVORITES) {
      throw new BadRequestException(ErrorCode.JOURNAL_FAVORITES_FULL);
    }
    await this.prisma.favoriteKzJournal.createMany({
      data: [{ userId, journalId }],
      skipDuplicates: true,
    });
  }

  async removeFavorite(userId: string, journalId: string): Promise<void> {
    await this.prisma.favoriteKzJournal.deleteMany({
      where: { userId, journalId },
    });
  }

  private async select(input: KzSearchInput): Promise<KzMatch[]> {
    const journals = candidatesFor(input, new Date());
    if (journals.length === 0) return [];
    const apiKey = await this.aiSettings.getDecryptedSubscriberChatKey();
    const answer = apiKey
      ? await this.gemini
          .generateJson({
            apiKey,
            systemInstruction: selectInstruction(input.language),
            prompt: selectPrompt(input, journals),
            schema: SELECT_SCHEMA,
            timeoutMs: SELECT_TIMEOUT_MS,
          })
          .catch(() => null)
      : null;
    const matches = answer && toMatches(answer.data, journals);
    if (!matches) {
      throw new ServiceUnavailableException(
        ErrorCode.JOURNAL_SEARCH_UNAVAILABLE,
      );
    }
    return matches;
  }

  /** Counts the search before it runs, so parallel requests cannot pass the limit. */
  private async takeOne(
    userId: string,
    periodStart: Date,
    isPro: boolean,
  ): Promise<void> {
    await this.prisma.kzJournalSearchUsage.upsert({
      where: { userId_periodStart: { userId, periodStart } },
      create: { userId, periodStart },
      update: {},
    });
    const taken = await this.prisma.kzJournalSearchUsage.updateMany({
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

  private async dropOldSearches(userId: string): Promise<void> {
    const old = await this.prisma.kzJournalSearch.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip: MAX_HISTORY,
      select: { id: true },
    });
    if (old.length > 0) {
      await this.prisma.kzJournalSearch.deleteMany({
        where: { id: { in: old.map(({ id }) => id) } },
      });
    }
  }

  private async isPro(userId: string): Promise<boolean> {
    const subscription = await this.subscriptions.getMyActive(userId);
    return subscription?.plan === SubscriptionPlan.PRO;
  }
}

function toSearchView(
  row: {
    id: string;
    createdAt: Date;
    input: Prisma.JsonValue;
    results: Prisma.JsonValue;
  },
  isPro: boolean,
) {
  const matches = row.results as unknown as KzMatch[];
  const shown = isPro ? matches : matches.slice(0, FREE_RESULTS);
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    input: row.input as unknown as KzSearchInput,
    isPro,
    total: matches.length,
    matches: toMatchViews(shown, isPro, new Date()),
  };
}

function toJson(value: object): Prisma.InputJsonValue {
  return value;
}
