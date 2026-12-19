/** Analyses of the calculation server. The FREE plan has the first two. */
export const FREE_KINDS = ['descriptive', 'correlation'] as const;
export const STATISTICS_KINDS = [
  ...FREE_KINDS,
  'ttest',
  'anova',
  'chi_square',
  'nonparametric',
  'regression',
  'logistic',
  'panel',
  'learning',
  'reliability',
  'efa',
  'cfa',
  'pca',
  'cluster',
  'pls',
  'kappa',
] as const;
export const ANALYSIS_KINDS = [
  ...STATISTICS_KINDS,
  'transform',
  'python',
  'r',
  'qualitative',
] as const;

export type StatisticsKind = (typeof STATISTICS_KINDS)[number];
export type AnalysisKind = (typeof ANALYSIS_KINDS)[number];

export const LANGS = ['kk', 'ru'] as const;
export type Lang = (typeof LANGS)[number];

export const FREE_FORMATS = ['csv', 'xlsx'];
export const PRO_FORMATS = [
  ...FREE_FORMATS,
  'sav',
  'zsav',
  'por',
  'dta',
  'tsv',
  'txt',
  'docx',
];

/** What the server accepts at all; the plans' own limits are lower and set by the admin. */
export const UPLOAD_CEILING_MB = 40;
export const MAX_PROJECTS = { free: 5, pro: 100 };
export const MAX_MESSAGES = 100;
export const MAX_CODE_LENGTH = 50_000;
export const MAX_PARAMS_LENGTH = 200_000;

/** Interviews: how much text one analysis reads and how much AI gets at a time. */
export const MAX_TEXT_LENGTH = 180_000;
export const TEXT_BATCH_LENGTH = 24_000;

export const ANALYSIS_SECONDS = 120;
export const CODE_SECONDS = 60;
/** Requests the browser waits for: the site's proxy gives up after a minute. */
export const QUICK_SECONDS = 40;
export const CHAT_TIMEOUT_MS = 50_000;
export const BACKGROUND_AI_TIMEOUT_MS = 120_000;
/** A run that takes longer was cut off by a restart. */
export const STALE_AFTER_MS = 15 * 60_000;
