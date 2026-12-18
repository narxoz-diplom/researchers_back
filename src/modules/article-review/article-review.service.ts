import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SubscriptionPlan } from '@prisma/client';
import { ErrorCode } from '../../common/errors/error-codes';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAiSettingsService } from '../ai/platform-ai-settings.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import {
  ARTICLE_REVIEW_LIMIT_BASIC,
  ARTICLE_REVIEW_LIMIT_PRO,
  ISSUE_SEVERITIES,
  REVIEW_CRITERIA,
  REVIEW_VERDICTS,
} from './article-review.constants';
import {
  buildSystemInstruction,
  buildUserPrompt,
  REVIEW_SCHEMA,
} from './article-review.prompt';
import {
  ArticleReviewDto,
  ArticleReviewIssueDto,
  ArticleReviewStatusDto,
} from './dto/article-review-response.dto';
import { ReviewArticleDto } from './dto/review-article.dto';
import { GeminiReviewClient } from './gemini-review.client';

const MAX_ISSUES = 12;
const MAX_STRENGTHS = 4;

type Review = Omit<ArticleReviewDto, 'remaining'>;

@Injectable()
export class ArticleReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly platformAiSettings: PlatformAiSettingsService,
    private readonly gemini: GeminiReviewClient,
  ) {}

  async getStatus(userId: string): Promise<ArticleReviewStatusDto> {
    const periodStart = startOfUtcMonth(new Date());
    const [settings, limit, usage] = await Promise.all([
      this.platformAiSettings.getSubscriberChatSettings(),
      this.resolveLimit(userId),
      this.prisma.articleReviewUsage.findUnique({
        where: { userId_periodStart: { userId, periodStart } },
        select: { reviewCount: true },
      }),
    ]);

    return {
      available: settings.hasApiKey,
      limit,
      remaining: Math.max(0, limit - (usage?.reviewCount ?? 0)),
    };
  }

  async review(
    userId: string,
    dto: ReviewArticleDto,
  ): Promise<ArticleReviewDto> {
    const apiKey =
      await this.platformAiSettings.getDecryptedSubscriberChatKey();
    if (!apiKey) {
      throw new ServiceUnavailableException(
        ErrorCode.ARTICLE_REVIEW_UNAVAILABLE,
      );
    }

    const limit = await this.resolveLimit(userId);
    const periodStart = startOfUtcMonth(new Date());
    await this.takeOne(userId, periodStart, limit);

    let review: Review;
    let tokens: number;
    try {
      const answer = await this.gemini.generateJson({
        apiKey,
        systemInstruction: buildSystemInstruction(
          dto.articleType,
          dto.language,
        ),
        prompt: buildUserPrompt(dto.text, dto.journal),
        schema: REVIEW_SCHEMA,
      });
      review = toReview(answer.data, dto.text);
      tokens = answer.tokens;
    } catch (error) {
      // A review the author did not get does not count.
      await this.prisma.articleReviewUsage.updateMany({
        where: { userId, periodStart, reviewCount: { gt: 0 } },
        data: { reviewCount: { decrement: 1 } },
      });
      throw error;
    }

    const usage = await this.prisma.articleReviewUsage.update({
      where: { userId_periodStart: { userId, periodStart } },
      data: { tokenCount: { increment: Math.max(0, Math.trunc(tokens)) } },
      select: { reviewCount: true },
    });

    return { ...review, remaining: Math.max(0, limit - usage.reviewCount) };
  }

  /** Counts the review before it runs, so parallel requests cannot pass the limit. */
  private async takeOne(
    userId: string,
    periodStart: Date,
    limit: number,
  ): Promise<void> {
    await this.prisma.articleReviewUsage.upsert({
      where: { userId_periodStart: { userId, periodStart } },
      create: { userId, periodStart },
      update: {},
    });
    const taken = await this.prisma.articleReviewUsage.updateMany({
      where: { userId, periodStart, reviewCount: { lt: limit } },
      data: { reviewCount: { increment: 1 } },
    });
    if (taken.count === 0) {
      throw new ForbiddenException(ErrorCode.ARTICLE_REVIEW_LIMIT_EXCEEDED);
    }
  }

  private async resolveLimit(userId: string): Promise<number> {
    const subscription = await this.subscriptions.getMyActive(userId);
    return subscription?.plan === SubscriptionPlan.PRO
      ? ARTICLE_REVIEW_LIMIT_PRO
      : ARTICLE_REVIEW_LIMIT_BASIC;
  }
}

/** Keeps only what has the expected shape, and only quotes that are really in the article. */
export function toReview(data: unknown, manuscript: string): Review {
  const raw = asRecord(data);
  const verdict = oneOf(REVIEW_VERDICTS, raw.verdict);
  const summary = asText(raw.summary);
  if (!verdict || !summary) {
    throw new ServiceUnavailableException(ErrorCode.ARTICLE_REVIEW_UNAVAILABLE);
  }

  const criteria = REVIEW_CRITERIA.flatMap((criterion) => {
    const item = asList(raw.criteria)
      .map(asRecord)
      .find((entry) => entry.criterion === criterion);
    const score = Number(item?.score);
    if (!item || !Number.isFinite(score)) return [];
    return [
      {
        criterion,
        score: Math.min(5, Math.max(1, Math.round(score))),
        comment: asText(item.comment),
      },
    ];
  });

  const haystack = normalize(manuscript);
  const issues = asList(raw.issues)
    .map(asRecord)
    .flatMap((item): ArticleReviewIssueDto[] => {
      const problem = asText(item.problem);
      if (!problem) return [];
      const quote = asText(item.quote).replace(/^["«“]+|["»”]+$/g, '');
      const found = quote.length > 0 && haystack.includes(normalize(quote));
      return [
        {
          severity: oneOf(ISSUE_SEVERITIES, item.severity) ?? 'major',
          section: asText(item.section),
          problem,
          ...(found ? { quote } : {}),
          fix: asText(item.fix),
        },
      ];
    })
    .sort(
      (a, b) =>
        ISSUE_SEVERITIES.indexOf(a.severity) -
        ISSUE_SEVERITIES.indexOf(b.severity),
    )
    .slice(0, MAX_ISSUES);

  return {
    verdict,
    summary,
    criteria,
    strengths: asList(raw.strengths)
      .map(asText)
      .filter(Boolean)
      .slice(0, MAX_STRENGTHS),
    issues,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function oneOf<T extends string>(
  options: readonly T[],
  value: unknown,
): T | undefined {
  return options.find((option) => option === value);
}

/** Line breaks, quote marks and dashes differ between a file and an answer about it. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”«»„]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function startOfUtcMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}
