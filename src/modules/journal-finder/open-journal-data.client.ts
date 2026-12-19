import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  asList,
  asNumber,
  asRecord,
  asText,
} from '../../common/utils/json-shape';
import { PlatformAiSettingsService } from '../ai/platform-ai-settings.service';
import { OPEN_DATA_TIMEOUT_MS, RECENT_YEARS } from './journal-finder.constants';
import type {
  DoajData,
  JournalData,
  SimilarWork,
} from './journal-finder.types';

const OPENALEX_URL = 'https://api.openalex.org';
const DOAJ_URL = 'https://doaj.org/api/v4/search/journals';
/** The most ids OpenAlex takes in one filter. */
const BATCH = 100;
const DOAJ_BATCH = 30;
const SEMANTIC_MAX_CHARS = 1_400;

const SOURCE_FIELDS = [
  'id',
  'issn_l',
  'issn',
  'display_name',
  'host_organization_name',
  'type',
  'counts_by_year',
  'summary_stats',
  'is_oa',
  'is_in_doaj',
  'is_suspected_hijacked',
  'apc_usd',
  'country_code',
  'homepage_url',
  'topics',
].join(',');

/** Journals and articles from OpenAlex and DOAJ. Both publish their data under CC0. */
@Injectable()
export class OpenJournalDataClient {
  private readonly logger = new Logger(OpenJournalDataClient.name);

  constructor(private readonly settings: PlatformAiSettingsService) {}

  /** Recent articles whose meaning is close to the text, with the journal of each. */
  async findSimilarWorks(text: string): Promise<SimilarWork[]> {
    const payload = await this.openAlex('/works', {
      'search.semantic': text.slice(0, SEMANTIC_MAX_CHARS),
      filter: `publication_year:${recentYears()}`,
      per_page: '50',
      select:
        'id,title,publication_year,relevance_score,primary_location,primary_topic',
    });
    return asList(payload.results).map(asRecord).flatMap(toSimilarWork);
  }

  /** How many recent articles on a topic each journal published. */
  async countTopicWorks(topicId: string): Promise<Map<string, number>> {
    const payload = await this.openAlex('/works', {
      filter: `primary_topic.id:${topicId},publication_year:${recentYears()},primary_location.source.type:journal`,
      group_by: 'primary_location.source.id',
      per_page: '200',
    });
    return new Map(
      asList(payload.group_by)
        .map(asRecord)
        .map((group): [string, number] => [
          shortId(group.key),
          asNumber(group.count) ?? 0,
        ])
        .filter(([id]) => /^S\d+$/.test(id)),
    );
  }

  async getJournals(ids: string[]): Promise<JournalData[]> {
    const pages = await Promise.all(
      chunk(ids, BATCH).map((batch) =>
        this.openAlex('/sources', {
          filter: `ids.openalex:${batch.join('|')}`,
          per_page: String(BATCH),
          select: SOURCE_FIELDS,
        }),
      ),
    );
    return pages
      .flatMap((page) => asList(page.results))
      .map(asRecord)
      .filter((source) => source.type === 'journal')
      .flatMap(toJournal);
  }

  /** APC, time to publication and links for open access journals, by ISSN. Optional data: failures are not fatal. */
  async getDoaj(issns: string[]): Promise<Map<string, DoajData>> {
    const found = new Map<string, DoajData>();
    await Promise.all(
      chunk(issns, DOAJ_BATCH).map(async (batch) => {
        const query = batch
          .flatMap((issn) => [
            `bibjson.eissn.exact:"${issn}"`,
            `bibjson.pissn.exact:"${issn}"`,
          ])
          .join(' OR ');
        try {
          const response = await fetch(
            `${DOAJ_URL}/${encodeURIComponent(query)}?pageSize=100`,
            { signal: AbortSignal.timeout(OPEN_DATA_TIMEOUT_MS) },
          );
          if (!response.ok) throw new Error(`status=${response.status}`);
          const payload = asRecord(await response.json());
          for (const item of asList(payload.results)) {
            const bibjson = asRecord(asRecord(item).bibjson);
            const data = toDoaj(bibjson);
            for (const issn of [asText(bibjson.eissn), asText(bibjson.pissn)]) {
              if (issn) found.set(issn, data);
            }
          }
        } catch (error) {
          this.logger.warn(`DOAJ lookup failed: ${messageOf(error)}`);
        }
      }),
    );
    return found;
  }

  private async openAlex(
    path: string,
    params: Record<string, string>,
  ): Promise<Record<string, unknown>> {
    const apiKey = await this.settings.getDecryptedOpenAlexKey();
    const query = new URLSearchParams(params);
    if (apiKey) query.set('api_key', apiKey);
    try {
      const response = await fetch(`${OPENALEX_URL}${path}?${query}`, {
        signal: AbortSignal.timeout(OPEN_DATA_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`status=${response.status}`);
      return asRecord(await response.json());
    } catch (error) {
      // The address holds the key and the topic of an unpublished article: never log it.
      this.logger.warn(`OpenAlex ${path} failed: ${messageOf(error)}`);
      throw new ServiceUnavailableException(
        ErrorCode.JOURNAL_SEARCH_UNAVAILABLE,
      );
    }
  }
}

function toSimilarWork(work: Record<string, unknown>): SimilarWork[] {
  const source = asRecord(asRecord(work.primary_location).source);
  const title = asText(work.title);
  if (source.type !== 'journal' || !title) return [];
  return [
    {
      id: shortId(work.id),
      title,
      year: asNumber(work.publication_year),
      journalId: shortId(source.id),
      relevance: Math.min(1, Math.max(0, asNumber(work.relevance_score) ?? 0)),
      topicId: shortId(asRecord(work.primary_topic).id) || null,
    },
  ];
}

export function toJournal(source: Record<string, unknown>): JournalData[] {
  const id = shortId(source.id);
  const title = asText(source.display_name);
  const issns = asList(source.issn).map(asText).filter(Boolean);
  if (!id || !title || issns.length === 0) return [];

  const thisYear = new Date().getUTCFullYear();
  const years = asList(source.counts_by_year)
    .map(asRecord)
    .map((entry) => ({
      year: asNumber(entry.year) ?? 0,
      works: asNumber(entry.works_count) ?? 0,
    }));
  // The current year is not over, so the yearly number comes from the two before it.
  const finished = years.filter(
    ({ year }) => year === thisYear - 1 || year === thisYear - 2,
  );
  const topics = asList(source.topics).map(asRecord);

  return [
    {
      id,
      title,
      issns,
      publisher: asText(source.host_organization_name) || null,
      website: webAddress(source.homepage_url),
      country: asText(source.country_code) || null,
      isOpenAccess: source.is_oa === true,
      isInDoaj: source.is_in_doaj === true,
      isSuspectedHijacked: source.is_suspected_hijacked === true,
      apcUsd: asNumber(source.apc_usd),
      hIndex: asNumber(asRecord(source.summary_stats).h_index),
      worksPerYear: finished.length
        ? Math.round(
            finished.reduce((sum, { works }) => sum + works, 0) /
              finished.length,
          )
        : null,
      recentWorks: years
        .filter(({ year }) => year > thisYear - RECENT_YEARS)
        .reduce((sum, { works }) => sum + works, 0),
      topics: topics
        .map((topic) => asText(topic.display_name))
        .filter(Boolean)
        .slice(0, 10),
      subjects: unique(
        topics.map((topic) => asText(asRecord(topic.field).display_name)),
      ).slice(0, 3),
      fieldCodes: unique(
        topics.flatMap((topic) => [
          codeOf(asRecord(topic.field).id),
          codeOf(asRecord(topic.subfield).id),
        ]),
      ),
      doaj: null,
    },
  ];
}

function toDoaj(bibjson: Record<string, unknown>): DoajData {
  const apc = asRecord(bibjson.apc);
  const price = asRecord(asList(apc.max)[0]);
  const ref = asRecord(bibjson.ref);
  return {
    hasApc: typeof apc.has_apc === 'boolean' ? apc.has_apc : null,
    apcPrice: asNumber(price.price),
    apcCurrency: asText(price.currency) || null,
    apcUrl: webAddress(apc.url),
    weeksToPublish: asNumber(bibjson.publication_time_weeks),
    aimsUrl: webAddress(ref.aims_scope),
    instructionsUrl: webAddress(ref.author_instructions),
    keywords: asList(bibjson.keywords).map(asText).filter(Boolean).slice(0, 8),
  };
}

/** Only web addresses: these values end up in links. */
function webAddress(value: unknown): string | null {
  const address = asText(value);
  return /^https?:\/\//i.test(address) ? address : null;
}

function shortId(value: unknown): string {
  return asText(value).split('/').pop() ?? '';
}

function codeOf(value: unknown): number {
  return Number(shortId(value)) || 0;
}

function recentYears(): string {
  const year = new Date().getUTCFullYear();
  return `${year - RECENT_YEARS + 1}-${year}`;
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)].filter(Boolean);
}

function chunk<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}
