import { KZ_JOURNALS } from './data/kz-journals.data';
import type { KzSearchInput } from './dto/search-kz-journals.dto';
import type {
  KzEntryState,
  KzJournal,
  KzListEntry,
  KzMatch,
} from './kz-journals.types';

const BY_ID = new Map(KZ_JOURNALS.map((journal) => [journal.id, journal]));

export const findJournal = (id: string) => BY_ID.get(id);

/** Whether articles published now count. Months are compared as «YYYY-MM». */
export function entryState(
  { since, until }: Pick<KzListEntry, 'since' | 'until'>,
  now: Date,
): KzEntryState {
  // Kazakhstan is five hours ahead of UTC.
  const month = new Date(now.getTime() + 5 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 7);
  if (until && isReached(until, month)) return 'ended';
  return isReached(since, month) ? 'current' : 'upcoming';
}

/** An issue («2024 №3») has no date, so it counts as reached once its year has come. */
function isReached(moment: string, month: string): boolean {
  return moment.includes('№')
    ? moment.slice(0, 4) <= month.slice(0, 4)
    : moment <= month;
}

export function toJournalView(journal: KzJournal, now: Date) {
  return {
    id: journal.id,
    title: journal.title,
    siteTitle: journal.siteTitle,
    formerTitle: journal.formerTitle,
    publisher: journal.publisher,
    issns: journal.issns,
    website: journal.website,
    isPublisherPage: journal.isPublisherPage ?? false,
    siteIssue: journal.siteIssue,
    entries: journal.entries.map((entry) => ({
      ...entry,
      state: entryState(entry, now),
    })),
  };
}

/** Journals the author may still choose: one line has to fit every wish at once. */
export function candidatesFor(
  { field, lists }: Pick<KzSearchInput, 'field' | 'lists'>,
  now: Date,
): KzJournal[] {
  return KZ_JOURNALS.filter(({ entries }) =>
    entries.some(
      (entry) =>
        entryState(entry, now) !== 'ended' &&
        (!field || entry.groups.includes(field)) &&
        (lists.length === 0 || lists.includes(entry.list)),
    ),
  );
}

export function toMatchViews(matches: KzMatch[], isPro: boolean, now: Date) {
  return matches.flatMap(({ id, score, reason }) => {
    // A journal may have left the list since the search.
    const journal = findJournal(id);
    return journal
      ? [
          {
            journal: toJournalView(journal, now),
            score,
            reason: isPro ? reason : null,
          },
        ]
      : [];
  });
}
