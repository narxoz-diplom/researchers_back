import { BadRequestException, Injectable } from '@nestjs/common';
import { ErrorCode } from '../../common/errors/error-codes';
import { PlatformAiSettingsService } from '../ai/platform-ai-settings.service';
import { GeminiReviewClient } from '../article-review/gemini-review.client';
import type { SearchJournalsDto } from './dto/search-journals.dto';
import {
  JournalCatalogService,
  type CachedJournal,
} from './journal-catalog.service';
import {
  DESCRIBE_TIMEOUT_MS,
  MAX_CANDIDATES,
  MAX_RESULTS,
  MAX_WARNINGS,
  MIN_RATE_TIME_MS,
  RATE_TIMEOUT_MS,
  SEARCH_DEADLINE_MS,
} from './journal-finder.constants';
import {
  DESCRIBE_INSTRUCTION,
  DESCRIBE_SCHEMA,
  describePrompt,
  RATE_SCHEMA,
  rateInstruction,
  ratePrompt,
  toDescription,
  toRatings,
  type ArticleDescription,
} from './journal-finder.prompts';
import type {
  JournalMatch,
  SearchResults,
  SimilarWork,
} from './journal-finder.types';
import {
  JournalRegistryService,
  type RegistryEntry,
} from './journal-registry.service';
import { dataScore, finalScore, mainTopics } from './journal-scoring';
import { matchesFilters } from './journal-view';
import { OpenJournalDataClient } from './open-journal-data.client';

/** A journal that hardly publishes is not worth suggesting. */
const MIN_RECENT_WORKS = 10;
/** Below this a discontinued journal is too far from the topic to warn about. */
const MIN_WARNING_SCORE = 35;

interface Candidate extends CachedJournal, RegistryEntry {
  data: number;
  similar: SimilarWork[];
}

type Rating = { fit: number; reason: string };
type Ratings = Map<number, Rating>;

/**
 * Finds journals for an article: similar recent articles and their topics lead to real journals,
 * AI only describes the article and judges the journals found. It cannot add any.
 */
@Injectable()
export class JournalSearchService {
  constructor(
    private readonly aiSettings: PlatformAiSettingsService,
    private readonly gemini: GeminiReviewClient,
    private readonly openData: OpenJournalDataClient,
    private readonly catalog: JournalCatalogService,
    private readonly registry: JournalRegistryService,
  ) {}

  async find(dto: SearchJournalsDto): Promise<SearchResults> {
    const deadline = Date.now() + SEARCH_DEADLINE_MS;
    const apiKey = await this.aiSettings.getDecryptedSubscriberChatKey();
    const described = apiKey ? await this.describe(apiKey, dto) : null;
    const description = described ?? describeWithoutAi(dto);

    const candidates = await this.findCandidates(dto, description);
    const fitting = candidates.filter((item) =>
      matchesFilters(item.journal, item.metrics.quartile, dto),
    );
    const chosen = fitting
      .filter((item) => !isDropped(item))
      .slice(0, MAX_RESULTS);
    const warnings = fitting
      .filter((item) => isDropped(item) && item.data >= MIN_WARNING_SCORE)
      .slice(0, MAX_WARNINGS);

    const timeLeft = Math.min(RATE_TIMEOUT_MS, deadline - Date.now());
    const ratings: Ratings =
      apiKey && described && chosen.length > 0 && timeLeft > MIN_RATE_TIME_MS
        ? await this.rate(apiKey, dto, description, chosen, timeLeft)
        : new Map<number, Rating>();

    return {
      query: description.summary,
      keywords: description.keywords,
      aiUsed: ratings.size > 0,
      scopusChecked: candidates.some(
        ({ scopus }) => scopus.state !== 'verification_required',
      ),
      matches: chosen
        .map((item, index) => {
          const rating = ratings.get(index);
          return toMatch(
            item,
            finalScore(item.data, rating?.fit ?? null),
            rating?.reason || null,
          );
        })
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0)),
      warnings: warnings.map((item) => toMatch(item, item.data, null)),
    };
  }

  private async findCandidates(
    dto: SearchJournalsDto,
    description: ArticleDescription,
  ): Promise<Candidate[]> {
    const works = await this.findWorks(description);
    const topics = await Promise.all(
      mainTopics(works).map(async ({ id, weight }) => ({
        weight,
        // The other topics and the similar articles still say enough.
        counts: await this.openData
          .countTopicWorks(id)
          .catch(() => new Map<string, number>()),
      })),
    );

    const ids = new Set([
      ...works.map(({ journalId }) => journalId),
      ...topics.flatMap(({ counts }) => [...counts.keys()]),
    ]);
    const journals = await this.catalog.getJournals([...ids]);
    const registry = await this.registry.lookUp(
      journals.map(({ journal }) => journal),
    );

    const candidates = journals
      .flatMap((item): Candidate[] => {
        const { journal } = item;
        const entry = registry.get(journal.id);
        // With the official list at hand, journals outside Scopus are of no use here.
        if (!entry || entry.scopus.state === 'not_found') return [];
        if (journal.recentWorks < MIN_RECENT_WORKS) return [];
        return [
          {
            ...item,
            ...entry,
            data: dataScore(journal, works, topics, dto.field),
            similar: works.filter(({ journalId }) => journalId === journal.id),
          },
        ];
      })
      .sort((a, b) => b.data - a.data)
      .slice(0, MAX_CANDIDATES);

    await this.catalog.addDoaj(candidates);
    return candidates;
  }

  private async findWorks({
    summary,
    shortQuery,
  }: ArticleDescription): Promise<SimilarWork[]> {
    // One search a second is allowed here, so they run one after the other. Either one is enough.
    const exact = await this.openData
      .findSimilarWorks(summary)
      .catch(() => null);
    const broad = await this.openData
      .findSimilarWorks(shortQuery)
      .catch((error: unknown) => {
        if (!exact) throw error;
        return [];
      });
    return [
      ...new Map(
        [...broad, ...(exact ?? [])].map((work) => [work.id, work]),
      ).values(),
    ].sort((a, b) => b.relevance - a.relevance);
  }

  private async describe(
    apiKey: string,
    dto: SearchJournalsDto,
  ): Promise<ArticleDescription | null> {
    try {
      const { data } = await this.gemini.generateJson({
        apiKey,
        systemInstruction: DESCRIBE_INSTRUCTION,
        prompt: describePrompt(dto),
        schema: DESCRIBE_SCHEMA,
        timeoutMs: DESCRIBE_TIMEOUT_MS,
      });
      return toDescription(data);
    } catch {
      // Without AI the search still works for English texts.
      return null;
    }
  }

  private async rate(
    apiKey: string,
    dto: SearchJournalsDto,
    description: ArticleDescription,
    chosen: Candidate[],
    timeoutMs: number,
  ): Promise<Ratings> {
    try {
      const { data } = await this.gemini.generateJson({
        apiKey,
        systemInstruction: rateInstruction(dto.language),
        prompt: ratePrompt(
          description,
          chosen.map(({ journal, similar }) => ({
            journal,
            similarTitles: similar.slice(0, 3).map(({ title }) => title),
          })),
        ),
        schema: RATE_SCHEMA,
        timeoutMs,
      });
      return toRatings(data, chosen.length);
    } catch {
      return new Map<number, Rating>();
    }
  }
}

/** Without AI the author's own words are searched, which works only in English. */
function describeWithoutAi(dto: SearchJournalsDto): ArticleDescription {
  const named = [dto.title, dto.keywords].filter(Boolean).join('. ');
  const text = [named, dto.abstract].filter(Boolean).join('. ');
  const cyrillic = text.match(/\p{Script=Cyrillic}/gu)?.length ?? 0;
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  if (cyrillic > latin) {
    throw new BadRequestException(ErrorCode.JOURNAL_SEARCH_NEEDS_ENGLISH);
  }
  return {
    summary: text.slice(0, 1_000),
    shortQuery: named || text.slice(0, 200),
    keywords: (dto.keywords ?? '')
      .split(/[,;]/)
      .map((keyword) => keyword.trim())
      .filter(Boolean)
      .slice(0, 8),
  };
}

function isDropped({ scopus }: Candidate): boolean {
  return scopus.state === 'discontinued' || scopus.state === 'inactive';
}

function toMatch(
  item: Candidate,
  score: number,
  reason: string | null,
): JournalMatch {
  return {
    journal: item.journal,
    fetchedAt: item.fetchedAt,
    scopus: item.scopus,
    metrics: item.metrics,
    score,
    reason,
    similarWorks: item.similar.slice(0, 5).map(({ id, title, year }) => ({
      title,
      year,
      url: `https://openalex.org/${id}`,
    })),
  };
}
