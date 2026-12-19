import type { Quartile, ScopusState } from './journal-finder.constants';

/** Open data about one journal, as cached in `Journal.data`. Null means nobody publishes it. */
export interface JournalData {
  id: string;
  title: string;
  issns: string[];
  publisher: string | null;
  website: string | null;
  country: string | null;
  isOpenAccess: boolean;
  isInDoaj: boolean;
  isSuspectedHijacked: boolean;
  apcUsd: number | null;
  hIndex: number | null;
  worksPerYear: number | null;
  /** Articles in the last RECENT_YEARS years, to judge how specialised the journal is. */
  recentWorks: number;
  topics: string[];
  subjects: string[];
  fieldCodes: number[];
  doaj: DoajData | null;
}

export interface DoajData {
  hasApc: boolean | null;
  apcPrice: number | null;
  apcCurrency: string | null;
  apcUrl: string | null;
  weeksToPublish: number | null;
  aimsUrl: string | null;
  instructionsUrl: string | null;
  keywords: string[];
}

export interface SimilarWork {
  id: string;
  title: string;
  year: number | null;
  journalId: string;
  relevance: number;
  topicId: string | null;
}

export interface ScopusCheck {
  state: ScopusState;
  /** Scopus source id, for a link to the official page. */
  sourceId: string | null;
  coverage: string | null;
  asOf: string | null;
}

export interface JournalMetrics {
  quartile: Quartile | null;
  citeScore: number | null;
  sjr: number | null;
  source: string | null;
  asOf: string | null;
}

/** One found journal, stored whole in `JournalSearch.results`. */
export interface JournalMatch {
  journal: JournalData;
  fetchedAt: string;
  scopus: ScopusCheck;
  metrics: JournalMetrics;
  /** Null for favourites: they are not tied to one article. */
  score: number | null;
  reason: string | null;
  similarWorks: { title: string; year: number | null; url: string }[];
}

export interface SearchResults {
  /** English description the search ran on, so the user sees what was understood. */
  query: string;
  keywords: string[];
  aiUsed: boolean;
  scopusChecked: boolean;
  matches: JournalMatch[];
  /** Fitting journals Scopus stopped covering: shown as a warning, never as a result. */
  warnings: JournalMatch[];
}

export interface JournalAdvice {
  bestFit: { journalId: string; title: string; text: string }[];
  q1Outlook: string;
  adaptation: { journalId: string; title: string; text: string }[];
  keywords: { current: string; suggested: string; why: string }[];
}
