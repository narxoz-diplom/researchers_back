import { ServiceUnavailableException } from '@nestjs/common';
import { ScopusSourceStatus, SubscriptionPlan } from '@prisma/client';
import { ErrorCode } from '../../common/errors/error-codes';
import type { SearchJournalsDto } from './dto/search-journals.dto';
import {
  FREE_RESULTS,
  FREE_SEARCHES_PER_MONTH,
} from './journal-finder.constants';
import {
  ratePrompt,
  toAdvice,
  toRatings,
  withoutForecasts,
} from './journal-finder.prompts';
import { JournalFinderService } from './journal-finder.service';
import type {
  JournalData,
  JournalMatch,
  SearchResults,
  SimilarWork,
} from './journal-finder.types';
import { JournalRegistryService } from './journal-registry.service';
import { JournalSearchService } from './journal-search.service';
import { dataScore, finalScore, mainTopics } from './journal-scoring';
import { matchesFilters, toSearchView } from './journal-view';

const journal = (change: Partial<JournalData> = {}): JournalData => ({
  id: 'S1',
  title: 'Waste Management',
  issns: ['0956-053X'],
  publisher: 'Elsevier BV',
  website: null,
  country: 'NL',
  isOpenAccess: false,
  isInDoaj: false,
  isSuspectedHijacked: false,
  apcUsd: 4000,
  hIndex: 200,
  worksPerYear: 600,
  recentWorks: 1_000,
  topics: ['Municipal Solid Waste Management'],
  subjects: ['Environmental Science'],
  fieldCodes: [23],
  doaj: null,
  ...change,
});

const match = (
  id: string,
  change: Partial<JournalMatch> = {},
): JournalMatch => ({
  journal: journal({ id, title: `Journal ${id}` }),
  fetchedAt: '2026-12-19T00:00:00.000Z',
  scopus: { state: 'verified', sourceId: '1', coverage: null, asOf: null },
  metrics: {
    quartile: 'Q1',
    citeScore: 9.1,
    sjr: null,
    source: 'Scopus',
    asOf: null,
  },
  score: 80,
  reason: 'fits',
  similarWorks: [],
  ...change,
});

const results = (count: number): SearchResults => ({
  query: 'q',
  keywords: [],
  aiUsed: true,
  scopusChecked: true,
  matches: Array.from({ length: count }, (_, index) => match(`S${index + 1}`)),
  warnings: [],
});

const work = (change: Partial<SimilarWork>): SimilarWork => ({
  id: 'W1',
  title: 'x',
  year: 2025,
  journalId: 'S1',
  relevance: 0.9,
  topicId: 'T1',
  ...change,
});

const WISH = {
  quartiles: [],
  publicationType: 'both' as const,
  apc: 'any' as const,
  origin: 'any' as const,
};

describe('journal scoring', () => {
  it('weights the main topics by closeness of the articles', () => {
    const topics = mainTopics([
      work({ relevance: 0.6 }),
      work({ relevance: 0.2, topicId: 'T2' }),
      work({ relevance: 0.9, topicId: null }),
    ]);
    expect(topics.map(({ id }) => id)).toEqual(['T1', 'T2']);
    expect(topics[0].weight).toBeCloseTo(0.75);
    expect(mainTopics([])).toEqual([]);
  });

  it('puts a specialised journal above a distant one and stays within 0-100', () => {
    const topics = [
      {
        weight: 1,
        counts: new Map([
          ['S1', 400],
          ['S2', 1],
        ]),
      },
    ];
    const close = dataScore(
      journal(),
      [work({}), work({ id: 'W2' })],
      topics,
      'environmental',
    );
    const far = dataScore(
      journal({ id: 'S2', fieldCodes: [27] }),
      [],
      topics,
      'environmental',
    );
    expect(close).toBeGreaterThan(far);
    expect(close).toBeLessThanOrEqual(100);
    expect(far).toBeGreaterThanOrEqual(0);
  });

  it('keeps the data score when AI gave none', () => {
    expect(finalScore(50, null)).toBe(50);
    expect(finalScore(50, 100)).toBe(80);
  });
});

describe('matchesFilters', () => {
  it('does not treat an unknown quartile or time as fitting', () => {
    expect(matchesFilters(journal(), null, WISH)).toBe(true);
    expect(
      matchesFilters(journal(), null, { ...WISH, quartiles: ['Q1'] }),
    ).toBe(false);
    expect(
      matchesFilters(journal(), 'Q1', { ...WISH, quartiles: ['Q1', 'Q2'] }),
    ).toBe(true);
    expect(matchesFilters(journal(), null, { ...WISH, maxWeeks: 10 })).toBe(
      false,
    );
  });

  it('separates free, paid, open and Kazakhstani journals', () => {
    const open = journal({ isOpenAccess: true, country: 'KZ' });
    expect(matchesFilters(journal(), null, { ...WISH, apc: 'free' })).toBe(
      true,
    );
    expect(matchesFilters(open, null, { ...WISH, apc: 'free' })).toBe(false);
    expect(matchesFilters(open, null, { ...WISH, apc: 'paid' })).toBe(true);
    expect(matchesFilters(open, null, { ...WISH, origin: 'kz' })).toBe(true);
    expect(
      matchesFilters(open, null, { ...WISH, origin: 'international' }),
    ).toBe(false);
    expect(
      matchesFilters(open, null, { ...WISH, publicationType: 'subscription' }),
    ).toBe(false);
  });
});

describe('answers of AI', () => {
  it('rates only listed journals, once each, within 0-100', () => {
    const ratings = toRatings(
      {
        ratings: [
          { number: 1, fit: 140, reason: 'a' },
          { number: 1, fit: 10, reason: 'again' },
          { number: 99, fit: 90, reason: 'invented' },
          { number: 2, reason: 'no fit' },
        ],
      },
      2,
    );
    expect([...ratings]).toEqual([[0, { fit: 100, reason: 'a' }]]);
  });

  it('drops invented journals and forecasts of acceptance', () => {
    const advice = toAdvice(
      {
        bestFit: [
          { number: 1, text: 'Тақырыбы жақын. Қабылдану мүмкіндігі 70%.' },
          { number: 9, text: 'invented' },
        ],
        q1Outlook: 'Шансы 40 процентов. Нужна большая выборка.',
        adaptation: [],
        keywords: [{ current: '', suggested: 'recycling', why: 'x' }],
      },
      [match('S1')],
    );
    expect(advice?.bestFit).toEqual([
      { journalId: 'S1', title: 'Journal S1', text: 'Тақырыбы жақын.' },
    ]);
    expect(advice?.q1Outlook).toBe('Нужна большая выборка.');
    expect(withoutForecasts('Мүмкіндік 60 пайыз.')).toBe('');
    expect(toAdvice(null, [])).toBeNull();
  });

  it('gets no Scopus data', () => {
    const prompt = ratePrompt({ summary: 's', shortQuery: 'q', keywords: [] }, [
      { journal: journal(), similarTitles: [] },
    ]);
    expect(prompt).not.toMatch(/scopus|quartile|citescore|\bQ[1-4]\b/i);
  });
});

describe('toSearchView', () => {
  const row = {
    id: 'x',
    createdAt: new Date(0),
    input: {},
    advice: { q1Outlook: 'secret' },
  };

  it('keeps PRO data out of the FREE answer but says how much there is', () => {
    const view = toSearchView(
      row,
      { ...results(12), warnings: [match('S99')] },
      false,
    );
    expect(view.matches).toHaveLength(FREE_RESULTS);
    expect(view.total).toBe(12);
    expect(view.matches[0].details).toBeNull();
    expect(view.warnings).toHaveLength(1);
    expect(view.advice).toBeNull();
    expect(JSON.stringify(view)).not.toMatch(/9\.1|secret|"fits"/);
  });

  it('shows everything to PRO', () => {
    const view = toSearchView(row, results(12), true);
    expect(view.matches).toHaveLength(12);
    expect(view.matches[0].details?.citeScore).toBe(9.1);
  });
});

describe('JournalSearchService', () => {
  const openData = { findSimilarWorks: jest.fn(), countTopicWorks: jest.fn() };
  const catalog = { getJournals: jest.fn(), addDoaj: jest.fn() };
  const registry = { lookUp: jest.fn() };
  const search = new JournalSearchService(
    { getDecryptedSubscriberChatKey: jest.fn() } as never,
    {} as never,
    openData as never,
    catalog as never,
    registry as never,
  );
  const dto = {
    ...WISH,
    title: 'Household waste',
    abstract: 'Survey of household waste separation.',
    field: 'environmental',
    language: 'ru',
  } as unknown as SearchJournalsDto;
  const entry = (state: string) => ({
    scopus: { ...match('S1').scopus, state },
    metrics: match('S1').metrics,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    openData.findSimilarWorks.mockResolvedValue([
      work({}),
      work({ id: 'W2', journalId: 'S2' }),
      work({ id: 'W3', journalId: 'S3' }),
    ]);
    openData.countTopicWorks.mockResolvedValue(new Map([['S1', 100]]));
    catalog.getJournals.mockResolvedValue(
      ['S1', 'S2', 'S3'].map((id) => ({
        journal: journal({ id }),
        fetchedAt: '',
      })),
    );
    registry.lookUp.mockResolvedValue(
      new Map([
        ['S1', entry('verified')],
        ['S2', entry('discontinued')],
        ['S3', entry('not_found')],
      ]),
    );
  });

  it('keeps discontinued journals out of the results and warns about them', async () => {
    const found = await search.find(dto);
    expect(found.matches.map(({ journal: { id } }) => id)).toEqual(['S1']);
    expect(found.warnings.map(({ journal: { id } }) => id)).toEqual(['S2']);
    expect(found.aiUsed).toBe(false);
  });

  it('goes on when one request of several fails, and stops when all do', async () => {
    openData.findSimilarWorks.mockRejectedValueOnce(new Error('503'));
    openData.countTopicWorks.mockRejectedValue(new Error('503'));
    expect((await search.find(dto)).matches).toHaveLength(1);
    openData.findSimilarWorks.mockRejectedValue(new Error('503'));
    await expect(search.find(dto)).rejects.toThrow('503');
  });

  it('asks for English when there is no AI to translate', async () => {
    await expect(
      search.find({ ...dto, title: 'Тұрмыстық қалдық', abstract: 'Сауалнама' }),
    ).rejects.toThrow(ErrorCode.JOURNAL_SEARCH_NEEDS_ENGLISH);
  });
});

describe('JournalRegistryService', () => {
  const prisma = {
    journalDataImport: { findFirst: jest.fn() },
    scopusSource: { findMany: jest.fn() },
    journalMetric: { findMany: jest.fn() },
  };
  const registry = new JournalRegistryService(prisma as never);
  const list = (asOf: Date) =>
    prisma.journalDataImport.findFirst.mockImplementation(
      ({ where }: { where: { kind: string } }) =>
        Promise.resolve(
          where.kind === 'SCOPUS' ? { id: 'i', label: 'Scopus', asOf } : null,
        ),
    );
  const source = (status: ScopusSourceStatus) => ({
    status,
    sourceId: '7',
    issn: '0956-053X',
    eissn: null,
    coverage: '1989-2026',
  });
  const stateOf = async () =>
    (await registry.lookUp([journal()])).get('S1')?.scopus.state;

  beforeEach(() => jest.resetAllMocks());

  it('confirms nothing without a list or with an old one', async () => {
    prisma.journalDataImport.findFirst.mockResolvedValue(null);
    expect(await stateOf()).toBe('verification_required');
    list(new Date(Date.now() - 120 * 24 * 3_600_000));
    expect(await stateOf()).toBe('verification_required');
    expect(prisma.scopusSource.findMany).not.toHaveBeenCalled();
  });

  it('reads the status from the official list', async () => {
    list(new Date());
    prisma.scopusSource.findMany.mockResolvedValue([]);
    expect(await stateOf()).toBe('not_found');
    prisma.scopusSource.findMany.mockResolvedValue([
      source(ScopusSourceStatus.DISCONTINUED),
    ]);
    expect(await stateOf()).toBe('discontinued');
    // A renamed journal: the old title is dropped, the new one is covered.
    prisma.scopusSource.findMany.mockResolvedValue([
      source(ScopusSourceStatus.DISCONTINUED),
      source(ScopusSourceStatus.ACTIVE),
    ]);
    expect(await stateOf()).toBe('verified');
  });
});

describe('JournalFinderService', () => {
  const prisma = {
    journalSearchUsage: { upsert: jest.fn(), updateMany: jest.fn() },
    journalSearch: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const subscriptions = { getMyActive: jest.fn() };
  const aiSettings = { getDecryptedSubscriberChatKey: jest.fn() };
  const gemini = { generateJson: jest.fn() };
  const searcher = { find: jest.fn() };
  const registry = { lookUp: jest.fn() };
  const service = new JournalFinderService(
    prisma as never,
    subscriptions as never,
    aiSettings as never,
    gemini as never,
    searcher as never,
    registry as never,
  );
  const dto = {
    abstract: 'text',
    consent: true,
    language: 'kk',
  } as unknown as SearchJournalsDto;
  const saved = (data: SearchResults) => ({
    id: 'x',
    createdAt: new Date(0),
    input: dto,
    results: data,
    advice: null,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.journalSearchUsage.updateMany.mockResolvedValue({ count: 1 });
    prisma.journalSearch.findMany.mockResolvedValue([]);
    searcher.find.mockResolvedValue(results(12));
    prisma.journalSearch.create.mockResolvedValue(saved(results(12)));
  });

  it('counts a FREE search against the monthly limit', async () => {
    const view = await service.search('u', dto);
    expect(view.matches).toHaveLength(FREE_RESULTS);
    expect(prisma.journalSearchUsage.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.journalSearchUsage.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          searchCount: { lt: FREE_SEARCHES_PER_MONTH },
        }) as unknown,
      }),
    );
  });

  it('refuses a search over the limit without running it', async () => {
    prisma.journalSearchUsage.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.search('u', dto)).rejects.toThrow(
      ErrorCode.JOURNAL_SEARCH_LIMIT_EXCEEDED,
    );
    expect(searcher.find).not.toHaveBeenCalled();
  });

  it('gives the search back when a source is down', async () => {
    searcher.find.mockRejectedValue(new ServiceUnavailableException());
    await expect(service.search('u', dto)).rejects.toThrow();
    expect(prisma.journalSearchUsage.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { searchCount: { decrement: 1 } } }),
    );
  });

  it('shows the present Scopus status in an old search', async () => {
    prisma.journalSearch.findFirst.mockResolvedValue(saved(results(1)));
    registry.lookUp.mockResolvedValue(
      new Map([
        [
          'S1',
          {
            scopus: { ...match('S1').scopus, state: 'discontinued' },
            metrics: match('S1').metrics,
          },
        ],
      ]),
    );
    const view = await service.getSearch('u', 'x');
    expect(view.matches[0].scopus.state).toBe('discontinued');
  });

  it('keeps the advisor for PRO and says when AI is down', async () => {
    await expect(service.advise('u', 'x')).rejects.toThrow(
      ErrorCode.PRO_REQUIRED,
    );
    subscriptions.getMyActive.mockResolvedValue({ plan: SubscriptionPlan.PRO });
    prisma.journalSearch.findFirst.mockResolvedValue(saved(results(2)));
    aiSettings.getDecryptedSubscriberChatKey.mockResolvedValue('key');
    gemini.generateJson.mockRejectedValue(new Error('down'));
    await expect(service.advise('u', 'x')).rejects.toThrow(
      ErrorCode.JOURNAL_ADVICE_UNAVAILABLE,
    );
  });
});
