export const FREE_SEARCHES_PER_MONTH = 3;
export const FREE_RESULTS = 5;
/** PRO has no monthly limit; this many journals are kept for one search. */
export const MAX_RESULTS = 30;
export const MAX_WARNINGS = 5;
export const MAX_HISTORY = 50;

/** nginx cuts a request at 60 s, so the steps together have to stay below it. */
/** Long enough for a second model when the first one is busy (gemini-review.client.ts). */
export const DESCRIBE_TIMEOUT_MS = 20_000;
export const RATE_TIMEOUT_MS = 25_000;
export const ADVICE_TIMEOUT_MS = 50_000;
export const OPEN_DATA_TIMEOUT_MS = 8_000;

/** Open journal data changes slowly, so it is fetched again after a month. */
export const JOURNAL_CACHE_MS = 30 * 24 * 60 * 60 * 1000;
/** Elsevier updates the source list monthly. An older one no longer proves anything. */
export const SCOPUS_LIST_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
export const RECENT_YEARS = 5;

export const RESEARCH_FIELDS = [
  'economics',
  'business',
  'social',
  'engineering',
  'environmental',
  'education',
  'computer',
  'medicine',
  'multidisciplinary',
  'other',
] as const;
export type ResearchField = (typeof RESEARCH_FIELDS)[number];

/** Field and subfield ids of OpenAlex (the same numbers as Scopus ASJC). */
export const FIELD_CODES: Record<ResearchField, number[]> = {
  economics: [20],
  business: [14],
  social: [33],
  engineering: [22],
  environmental: [23],
  education: [3304],
  computer: [17],
  medicine: [27],
  multidisciplinary: [],
  other: [],
};

export const QUARTILES = ['Q1', 'Q2', 'Q3', 'Q4'] as const;
export type Quartile = (typeof QUARTILES)[number];

export const PUBLICATION_TYPES = ['open', 'subscription', 'both'] as const;
export type PublicationType = (typeof PUBLICATION_TYPES)[number];

export const APC_OPTIONS = ['any', 'free', 'paid'] as const;
export type ApcOption = (typeof APC_OPTIONS)[number];

export const ORIGINS = ['any', 'kz', 'international'] as const;
export type JournalOrigin = (typeof ORIGINS)[number];

export const FINDER_LANGUAGES = ['kk', 'ru'] as const;
export type FinderLanguage = (typeof FINDER_LANGUAGES)[number];

export const SCOPUS_STATES = [
  'verified',
  'inactive',
  'discontinued',
  'not_found',
  'verification_required',
] as const;
export type ScopusState = (typeof SCOPUS_STATES)[number];

/** The whole search ends before nginx gives up on it. */
export const SEARCH_DEADLINE_MS = 54_000;
export const MIN_RATE_TIME_MS = 6_000;
/** Candidates that go through the filters, best by data first. */
export const MAX_CANDIDATES = 150;
export const MAX_FAVORITES = 100;
/** The official list has over 40,000 sources; a much shorter file is not it. */
export const MIN_SCOPUS_ROWS = 10_000;
