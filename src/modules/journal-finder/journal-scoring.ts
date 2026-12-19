import { FIELD_CODES } from './journal-finder.constants';
import type { ResearchField } from './journal-finder.constants';
import type { JournalData, SimilarWork } from './journal-finder.types';

const WEIGHTS = { similar: 0.4, topic: 0.4, field: 0.2 };
/** A journal that gives this share of its pages to the topic is fully specialised in it. */
const FULL_TOPIC_SHARE = 0.15;
const FULL_TOPIC_COUNT = 30;
const AI_WEIGHT = 0.6;

export interface TopicCounts {
  /** Share of the topic among similar articles, 0–1; the weights add up to 1. */
  weight: number;
  counts: Map<string, number>;
}

/** The topics that similar articles belong to, weighted by how close the articles are. */
export function mainTopics(
  works: SimilarWork[],
  limit = 3,
): { id: string; weight: number }[] {
  const sums = new Map<string, number>();
  for (const { topicId, relevance } of works) {
    if (topicId) sums.set(topicId, (sums.get(topicId) ?? 0) + relevance);
  }
  const top = [...sums].sort((a, b) => b[1] - a[1]).slice(0, limit);
  const total = top.reduce((sum, [, value]) => sum + value, 0);
  return total > 0
    ? top.map(([id, value]) => ({ id, weight: value / total }))
    : [];
}

/** 0–100 from what the journal really published. No opinion of AI in it. */
export function dataScore(
  journal: JournalData,
  works: SimilarWork[],
  topics: TopicCounts[],
  field: ResearchField,
): number {
  const own = works.filter(({ journalId }) => journalId === journal.id);
  const closest = Math.max(0, ...own.map(({ relevance }) => relevance));
  const similar =
    own.length > 0 ? closest * Math.min(1, 0.55 + 0.15 * (own.length - 1)) : 0;

  const topic = topics.reduce((sum, { weight, counts }) => {
    const count = counts.get(journal.id) ?? 0;
    const share = count / Math.max(20, journal.recentWorks);
    const focus = Math.min(1, Math.sqrt(share / FULL_TOPIC_SHARE));
    const volume = Math.min(
      1,
      Math.log10(1 + count) / Math.log10(1 + FULL_TOPIC_COUNT),
    );
    return sum + weight * focus * volume;
  }, 0);

  const codes = FIELD_CODES[field];
  const inField =
    codes.length === 0 ||
    codes.some((code) => journal.fieldCodes.includes(code));

  return Math.round(
    100 *
      (WEIGHTS.similar * similar +
        WEIGHTS.topic * topic +
        WEIGHTS.field * (inField ? 1 : 0.25)),
  );
}

export function finalScore(data: number, ai: number | null): number {
  return ai === null
    ? data
    : Math.round(AI_WEIGHT * ai + (1 - AI_WEIGHT) * data);
}
