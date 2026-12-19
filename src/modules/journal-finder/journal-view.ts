import { Prisma } from '@prisma/client';
import type { SearchJournalsDto } from './dto/search-journals.dto';
import { FREE_RESULTS } from './journal-finder.constants';
import type {
  JournalAdvice,
  JournalData,
  JournalMatch,
  SearchResults,
} from './journal-finder.types';

export type SearchInput = Omit<SearchJournalsDto, 'consent'>;

/** Whether a journal meets what the author asked for. What nobody publishes does not count as met. */
export function matchesFilters(
  journal: JournalData,
  quartile: string | null,
  wish: Pick<
    SearchInput,
    'quartiles' | 'publicationType' | 'apc' | 'maxWeeks' | 'origin'
  >,
): boolean {
  const { doaj, isOpenAccess, apcUsd, country } = journal;
  // In a subscription journal an author can publish without paying.
  const isFree = !isOpenAccess || doaj?.hasApc === false || apcUsd === 0;
  const hasApc = doaj?.hasApc === true || (apcUsd ?? 0) > 0;
  const weeks = doaj?.weeksToPublish;

  return (
    (wish.quartiles.length === 0 ||
      wish.quartiles.some((item) => item === quartile)) &&
    (wish.publicationType !== 'open' || isOpenAccess) &&
    (wish.publicationType !== 'subscription' || !isOpenAccess) &&
    (wish.apc !== 'free' || isFree) &&
    (wish.apc !== 'paid' || hasApc) &&
    (!wish.maxWeeks || (!!weeks && weeks <= wish.maxWeeks)) &&
    (wish.origin !== 'kz' || country === 'KZ') &&
    (wish.origin !== 'international' || country !== 'KZ')
  );
}

/** What the plan shows of a journal. `locked` tells the page that PRO shows more. */
export function toMatchView(match: JournalMatch, isPro: boolean) {
  const { journal, metrics, scopus } = match;
  const { doaj } = journal;
  return {
    id: journal.id,
    title: journal.title,
    issns: journal.issns,
    publisher: journal.publisher,
    website: journal.website,
    country: journal.country,
    isOpenAccess: journal.isOpenAccess,
    isInDoaj: journal.isInDoaj,
    isSuspectedHijacked: journal.isSuspectedHijacked,
    subjects: journal.subjects,
    topics: journal.topics,
    aimsUrl: doaj?.aimsUrl ?? null,
    fetchedAt: match.fetchedAt,
    score: match.score,
    scopus,
    quartile: metrics.quartile,
    metricsSource: metrics.source,
    metricsAsOf: metrics.asOf,
    locked: !isPro,
    details: isPro
      ? {
          citeScore: metrics.citeScore,
          sjr: metrics.sjr,
          hIndex: journal.hIndex,
          worksPerYear: journal.worksPerYear,
          hasApc: doaj?.hasApc ?? null,
          apcPrice: doaj?.apcPrice ?? journal.apcUsd,
          apcCurrency: doaj?.apcPrice ? doaj.apcCurrency : 'USD',
          apcUrl: doaj?.apcUrl ?? null,
          weeksToPublish: doaj?.weeksToPublish ?? null,
          instructionsUrl: doaj?.instructionsUrl ?? null,
          reason: match.reason,
          similarWorks: match.similarWorks,
        }
      : null,
  };
}

export function toSearchView(
  row: {
    id: string;
    createdAt: Date;
    input: Prisma.JsonValue;
    advice: Prisma.JsonValue;
  },
  results: SearchResults,
  isPro: boolean,
) {
  const shown = isPro
    ? results.matches
    : results.matches.slice(0, FREE_RESULTS);
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    input: row.input as unknown as SearchInput,
    query: results.query,
    keywords: results.keywords,
    aiUsed: results.aiUsed,
    scopusChecked: results.scopusChecked,
    total: results.matches.length,
    isPro,
    matches: shown.map((match) => toMatchView(match, isPro)),
    // A warning protects the author, so every plan sees it.
    warnings: results.warnings.map((match) => toMatchView(match, isPro)),
    advice: isPro ? (row.advice as unknown as JournalAdvice | null) : null,
  };
}
