import { ServiceUnavailableException } from '@nestjs/common';
import { SubscriptionPlan } from '@prisma/client';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  ARTICLE_REVIEW_LIMIT_BASIC,
  ARTICLE_REVIEW_LIMIT_PRO,
} from './article-review.constants';
import { ArticleReviewService, toReview } from './article-review.service';
import type { ReviewArticleDto } from './dto/review-article.dto';

const MANUSCRIPT =
  'The sample consisted of 45 students\nfrom one university in Almaty.';

const ANSWER = {
  verdict: 'major_revision',
  summary: 'The sample is not justified.',
  criteria: [
    { criterion: 'methodology', score: 9, comment: 'Weak sampling' },
    { criterion: 'unknown', score: 3, comment: 'x' },
  ],
  strengths: ['Clear topic'],
  issues: [
    { severity: 'minor', section: 'Title', problem: 'Too long', fix: 'Cut' },
    {
      severity: 'critical',
      section: 'Methods',
      problem: 'Small sample',
      quote: '“sample consisted of 45 students from one university”',
      fix: 'Justify it',
    },
    {
      severity: 'major',
      section: 'Results',
      problem: 'Invented quote',
      quote: 'these words are not in the article',
      fix: 'x',
    },
  ],
};

describe('ArticleReviewService', () => {
  const prisma = {
    articleReviewUsage: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
    },
  };
  const subscriptions = { getMyActive: jest.fn() };
  const platformAiSettings = {
    getSubscriberChatSettings: jest.fn(),
    getDecryptedSubscriberChatKey: jest.fn(),
  };
  const gemini = { generateJson: jest.fn() };
  const dto: ReviewArticleDto = {
    text: MANUSCRIPT,
    articleType: 'quantitative',
    language: 'kk',
    consent: true,
  };

  let service: ArticleReviewService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new ArticleReviewService(
      prisma as never,
      subscriptions as never,
      platformAiSettings as never,
      gemini as never,
    );
    subscriptions.getMyActive.mockResolvedValue(null);
    platformAiSettings.getDecryptedSubscriberChatKey.mockResolvedValue('key');
    prisma.articleReviewUsage.updateMany.mockResolvedValue({ count: 1 });
    prisma.articleReviewUsage.update.mockResolvedValue({ reviewCount: 1 });
    gemini.generateJson.mockResolvedValue({ data: ANSWER, tokens: 900 });
  });

  it('reviews the article and reports how many reviews are left', async () => {
    const review = await service.review('user-1', dto);

    expect(review.verdict).toBe('major_revision');
    expect(review.remaining).toBe(ARTICLE_REVIEW_LIMIT_BASIC - 1);
    expect(prisma.articleReviewUsage.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { tokenCount: { increment: 900 } } }),
    );
  });

  it('refuses without calling Gemini when the month is used up', async () => {
    prisma.articleReviewUsage.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.review('user-1', dto)).rejects.toMatchObject({
      response: { message: ErrorCode.ARTICLE_REVIEW_LIMIT_EXCEEDED },
    });
    expect(gemini.generateJson).not.toHaveBeenCalled();
  });

  it('gives the review back when Gemini fails', async () => {
    gemini.generateJson.mockRejectedValue(
      new ServiceUnavailableException(ErrorCode.ARTICLE_REVIEW_UNAVAILABLE),
    );

    await expect(service.review('user-1', dto)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(prisma.articleReviewUsage.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { reviewCount: { decrement: 1 } } }),
    );
  });

  it('does not count a review when no key is saved', async () => {
    platformAiSettings.getDecryptedSubscriberChatKey.mockResolvedValue(null);

    await expect(service.review('user-1', dto)).rejects.toMatchObject({
      response: { message: ErrorCode.ARTICLE_REVIEW_UNAVAILABLE },
    });
    expect(prisma.articleReviewUsage.upsert).not.toHaveBeenCalled();
  });

  it('gives PRO subscribers more reviews', async () => {
    platformAiSettings.getSubscriberChatSettings.mockResolvedValue({
      hasApiKey: true,
    });
    subscriptions.getMyActive.mockResolvedValue({ plan: SubscriptionPlan.PRO });
    prisma.articleReviewUsage.findUnique.mockResolvedValue({ reviewCount: 2 });

    await expect(service.getStatus('user-1')).resolves.toEqual({
      available: true,
      limit: ARTICLE_REVIEW_LIMIT_PRO,
      remaining: ARTICLE_REVIEW_LIMIT_PRO - 2,
    });
  });
});

describe('toReview', () => {
  it('sorts by severity, keeps real quotes and drops invented ones', () => {
    const { issues } = toReview(ANSWER, MANUSCRIPT);

    expect(issues.map((issue) => issue.severity)).toEqual([
      'critical',
      'major',
      'minor',
    ]);
    expect(issues[0].quote).toBe(
      'sample consisted of 45 students from one university',
    );
    expect(issues[1].quote).toBeUndefined();
  });

  it('clamps scores and skips unknown criteria', () => {
    expect(toReview(ANSWER, MANUSCRIPT).criteria).toEqual([
      { criterion: 'methodology', score: 5, comment: 'Weak sampling' },
    ]);
  });

  it('rejects an answer without a verdict', () => {
    expect(() => toReview({ summary: 'x' }, MANUSCRIPT)).toThrow(
      ServiceUnavailableException,
    );
  });
});
