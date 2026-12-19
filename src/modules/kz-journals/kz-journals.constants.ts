export const FREE_SEARCHES_PER_MONTH = 3;
export const FREE_RESULTS = 5;
/** PRO has no monthly limit; this many journals are kept for one search. */
export const MAX_RESULTS = 20;
/** Below this the topic is outside the scope of the journal, so it is not suggested. */
export const MIN_FIT = 40;
export const MAX_HISTORY = 50;
export const MAX_FAVORITES = 100;
/** nginx cuts a request at 60 s. */
export const SELECT_TIMEOUT_MS = 50_000;
