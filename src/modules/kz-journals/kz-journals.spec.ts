import { KZ_JOURNALS } from './data/kz-journals.data';
import { candidatesFor, entryState, toMatchViews } from './kz-journal-list';
import { selectPrompt, toMatches } from './kz-journals.prompts';

const NOW = new Date('2026-12-19T06:00:00Z');

describe('entryState', () => {
  it('compares months, «until» being the first that no longer counts', () => {
    expect(entryState({ since: '2021-03' }, NOW)).toBe('current');
    expect(entryState({ since: '2026-12' }, NOW)).toBe('current');
    expect(entryState({ since: '2027-01' }, NOW)).toBe('upcoming');
    expect(entryState({ since: '2021-03', until: '2026-12' }, NOW)).toBe(
      'ended',
    );
    expect(entryState({ since: '2021-03', until: '2027-01' }, NOW)).toBe(
      'current',
    );
  });

  it('switches at midnight in Kazakhstan', () => {
    const entry = { since: '2027-01' };
    expect(entryState(entry, new Date('2026-12-31T18:59:00Z'))).toBe(
      'upcoming',
    );
    expect(entryState(entry, new Date('2026-12-31T19:00:00Z'))).toBe('current');
  });

  it('understands issues', () => {
    expect(entryState({ since: '2024 №3' }, NOW)).toBe('current');
    expect(entryState({ since: '2027 №1' }, NOW)).toBe('upcoming');
    expect(entryState({ since: '2024 №1', until: '2025 №3' }, NOW)).toBe(
      'ended',
    );
  });
});

describe('the official list', () => {
  it('has unique ids and addresses and no broken lines', () => {
    const ids = KZ_JOURNALS.map(({ id }) => id);
    const sites = KZ_JOURNALS.flatMap(({ website }) => website ?? []);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(sites).size).toBe(sites.length);
    for (const { title, publisher, issns, website, entries } of KZ_JOURNALS) {
      expect(title && publisher.kk && publisher.ru).toBeTruthy();
      expect(entries.length).toBeGreaterThan(0);
      if (website) expect(website).toMatch(/^https?:\/\/[^\s]+$/);
      for (const issn of issns) expect(issn).toMatch(/^\d{4}-\d{3}[\dX]$/);
      for (const { since, until, groups, orders } of entries) {
        expect(since).toMatch(/^20\d\d(-(0[1-9]|1[0-2])| №\d+(\(\d+\))?)$/);
        if (until) expect(until > since).toBe(true);
        expect(groups.length).toBeGreaterThan(0);
        expect(orders.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('candidatesFor', () => {
  it('needs the field and the list in one line that has not ended', () => {
    const found = candidatesFor({ field: 'law', lists: [2] }, NOW);
    expect(found.length).toBeGreaterThan(5);
    for (const { entries } of found) {
      expect(
        entries.some(
          (entry) =>
            entry.list === 2 &&
            entry.groups.includes('law') &&
            entryState(entry, NOW) !== 'ended',
        ),
      ).toBe(true);
    }
    // It moved from list 2 to list 1 in January 2026.
    const moved = KZ_JOURNALS.find(
      ({ title }) => title === 'Gumilyov Journal of History',
    )!;
    expect(candidatesFor({ lists: [1] }, NOW)).toContain(moved);
    expect(candidatesFor({ lists: [2] }, NOW)).not.toContain(moved);
  });
});

describe('toMatches', () => {
  const journals = KZ_JOURNALS.slice(0, 5);

  it('keeps only journals of the list, best first', () => {
    const matches = toMatches(
      {
        journals: [
          { number: 2, fit: 71, reason: 'Сәйкес.' },
          { number: 1, fit: 180, reason: 'Жақын. Қабылдану мүмкіндігі 90%.' },
          { number: 2, fit: 99, reason: 'қайталау' },
          { number: 3, fit: 20, reason: 'алыс' },
          { number: 99, fit: 95, reason: 'ойдан шығарылған' },
        ],
      },
      journals,
    );
    expect(matches).toEqual([
      { id: journals[0].id, score: 100, reason: 'Жақын.' },
      { id: journals[1].id, score: 71, reason: 'Сәйкес.' },
    ]);
  });

  it('tells an empty answer from a broken one', () => {
    expect(toMatches({ journals: [] }, journals)).toEqual([]);
    expect(toMatches({ text: 'no' }, journals)).toBeNull();
  });

  it('shows the reason only to PRO and drops journals that left the list', () => {
    const matches = [
      { id: journals[0].id, score: 80, reason: 'Сәйкес.' },
      { id: 'gone', score: 70, reason: '' },
    ];
    expect(toMatchViews(matches, false, NOW)).toHaveLength(1);
    expect(toMatchViews(matches, false, NOW)[0].reason).toBeNull();
    expect(toMatchViews(matches, true, NOW)[0].reason).toBe('Сәйкес.');
  });
});

describe('selectPrompt', () => {
  it('numbers every candidate and stays far below the request limits', () => {
    const prompt = selectPrompt(
      { abstract: 'x'.repeat(5_000), lists: [], language: 'kk' },
      candidatesFor({ lists: [] }, NOW),
    );
    expect(prompt).toContain('1. Bulletin of the Karaganda university');
    expect(prompt.length).toBeLessThan(120_000);
  });
});
