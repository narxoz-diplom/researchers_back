/** Text in both languages of the site. */
export interface LocalText {
  kk: string;
  ru: string;
}

export const KZ_FIELDS = [
  'economics',
  'law',
  'education',
  'social',
  'politics',
  'philology',
  'history',
  'philosophy',
  'arts',
  'medicine',
  'biology',
  'ecology',
  'agriculture',
  'food',
  'chemistry',
  'physics',
  'math',
  'it',
  'engineering',
  'earth',
  'tourism',
  'security',
  'multi',
] as const;
export type KzField = (typeof KZ_FIELDS)[number];

/** The annexes of the official order. */
export const KZ_LISTS = [1, 2, 3, 4] as const;
export type KzList = (typeof KZ_LISTS)[number];

/** One line of the official list: in which field and from when articles in the journal count. */
export interface KzListEntry {
  list: KzList;
  field: LocalText;
  groups: KzField[];
  /** A month «2026-07» or an issue «2024 №3». */
  since: string;
  /** The first month or issue that no longer counts. */
  until?: string;
  /** The orders behind the line: «№ 603, 12.07.2024». */
  orders: string[];
}

export interface KzJournal {
  /** Never changes: favourites and saved searches point at it. */
  id: string;
  /** As in the official list. */
  title: string;
  /** What the journal calls itself on its site, when it differs. */
  siteTitle?: string;
  formerTitle?: string;
  publisher: LocalText;
  issns: string[];
  /** Only an address that was opened and shows this journal; null when none was found. */
  website: string | null;
  /** The address is a page of the publisher, not the journal's own site. */
  isPublisherPage?: boolean;
  /** What the visitor may run into, as of the last check of the addresses. */
  siteIssue?: 'certificate' | 'down';
  /** What it publishes by open data of OpenAlex (CC0); helps the AI to judge. */
  topics: string[];
  entries: KzListEntry[];
}

export type KzEntryState = 'current' | 'upcoming' | 'ended';

/** What a search keeps. The journal itself is read from the list each time. */
export interface KzMatch {
  id: string;
  score: number;
  reason: string;
}
