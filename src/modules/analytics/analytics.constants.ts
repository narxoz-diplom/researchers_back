/** Kazakhstan is on UTC+5 all year: days on the dashboard start at local midnight. */
export const LOCAL_UTC_OFFSET_HOURS = 5;

/** Periods the dashboard offers, in days. */
export const STATS_PERIODS = [7, 30, 90, 365] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];
export const DEFAULT_STATS_PERIOD: StatsPeriod = 30;

/** A viewer reopening the same course within this window counts once. */
export const VIEW_DEDUP_WINDOW_MS = 30 * 60_000;

export const TOP_COURSES_LIMIT = 10;
