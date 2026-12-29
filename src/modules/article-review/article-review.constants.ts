/** Reviews a month. Each one costs a few cents of the platform's Gemini key. */
export const ARTICLE_REVIEW_LIMIT_BASIC = 3;
export const ARTICLE_REVIEW_LIMIT_PRO = 15;

/** About 20,000 English words: longer than any journal article. */
export const ARTICLE_REVIEW_MAX_CHARS = 120_000;
export const ARTICLE_REVIEW_MIN_CHARS = 1_500;

export const ARTICLE_REVIEW_DEFAULT_MODEL = 'gemini-3.8-flash';
/**
 * Asked in turn when the first model is busy, slow or gone. Since December 2026 Google sends
 * old gemini-2.5-pro calls to gemini-3.8-flash, which then often answers 503. Measured from
 * the VPS on 2026-12-29 (gemini-check.yml): 3.5 Flash-Lite answered in 1 s but was busy too
 * a minute later, 3.6 Flash answered in 13.5 s, gemini-helium not in 45 s.
 */
export const ARTICLE_REVIEW_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
];

/** Nginx closes the request at 60 s, so the answer has to come before that. */
export const ARTICLE_REVIEW_TIMEOUT_MS = 55_000;

export const ARTICLE_TYPES = [
  'quantitative',
  'qualitative',
  'mixed',
  'review',
] as const;
export type ArticleType = (typeof ARTICLE_TYPES)[number];

export const REVIEW_LANGUAGES = ['kk', 'ru'] as const;
export type ReviewLanguage = (typeof REVIEW_LANGUAGES)[number];

export const REVIEW_CRITERIA = [
  'novelty',
  'literature',
  'methodology',
  'results',
  'discussion',
  'language',
] as const;
export type ReviewCriterion = (typeof REVIEW_CRITERIA)[number];

export const REVIEW_VERDICTS = [
  'ready',
  'minor_revision',
  'major_revision',
  'not_ready',
] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

export const ISSUE_SEVERITIES = ['critical', 'major', 'minor'] as const;
export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];
