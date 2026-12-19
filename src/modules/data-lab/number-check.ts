import type { LabResult } from './data-lab.types';

const NUMBER = /\d+(?:[.,]\d+)?|[.,]\d+/g;
/** Thresholds and levels any statistical text may name. */
const COMMON = [0.05, 0.01, 0.001, 95, 99, 90, 100];
/** Cut-offs of the textbooks, named when a method is explained. */
const CUTOFFS = [
  0.06, 0.08, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.708, 0.8, 0.85, 0.9, 0.95,
];
/** «p = …», «r(48) = …», «β = …»: a claim about a calculated value. */
const CLAIM =
  /(?:^|[^\p{L}])(?:p|r|t|F|z|U|W|H|b|d|M|SD|n|N|OR|CI|AVE|CR|HTMT|CFI|TLI|RMSEA|SRMR|AUC|β|α|ω|η²|ω²|χ²|ρ|κ|λ|R²|f²)\s*(?:\([^)]*\))?\s*[=<>≈≤≥]/u;

function numbersOf(text: string): { value: number; digits: number }[] {
  // «1 234» and «1 234» are one number.
  const joined = text.replace(/(\d)[\u00a0\u202f ](?=\d{3}(?!\d))/g, '$1');
  return (joined.match(NUMBER) ?? []).map((found) => {
    const plain = found.replace(',', '.');
    return {
      value: Number(plain.startsWith('.') ? `0${plain}` : plain),
      digits: plain.split('.')[1]?.length ?? 0,
    };
  });
}

/** Every number the calculation gave, and nothing else. */
export function knownNumbers(
  result: LabResult,
  ...texts: string[]
): Set<number> {
  const all = [
    ...texts,
    result.title,
    result.method.name,
    result.method.why,
    result.output ?? '',
    ...result.summary,
    ...result.recommendations,
    ...result.checks.flatMap((c) => [c.name, c.text]),
    ...result.tables.flatMap((t) => [
      t.title,
      t.note,
      ...t.columns,
      ...t.rows.flat(),
    ]),
  ].join(' \n ');
  const known = new Set(COMMON);
  for (const { value } of numbersOf(all)) known.add(value);
  if (result.n !== null) known.add(result.n);
  return known;
}

/**
 * Drops the sentences with a number that was not calculated.
 * A rounded number or a share written in percent is the same number; counting up to ten is free.
 */
export function keepProven(
  text: string,
  known: Set<number>,
): { text: string; dropped: number } {
  const values = [...known];
  const proven = (value: number, digits: number) =>
    (digits === 0 && value <= 10) ||
    values.some((v) => {
      const step = 10 ** digits;
      return [v, v * 100].some(
        (candidate) => Math.abs(candidate * step - value * step) <= 0.5 + 1e-6,
      );
    });
  const sentences = text.split(/(?<=[.!?…])\s+(?=[\p{Lu}«"(])/u);
  const kept = sentences.filter((sentence) =>
    numbersOf(sentence).every(({ value, digits }) => proven(value, digits)),
  );
  return { text: kept.join(' '), dropped: sentences.length - kept.length };
}

/** For a talk: methods may be explained freely, but a statistic must come from a calculation. */
export function keepProvenClaims(
  text: string,
  known: Set<number>,
): { text: string; dropped: number } {
  const wide = new Set([...known, ...CUTOFFS]);
  let dropped = 0;
  const lines = text.split('\n').map((line) =>
    line
      .split(/(?<=[.!?…])\s+(?=[\p{Lu}«"(])/u)
      .filter((sentence) => {
        const fine =
          !CLAIM.test(sentence) || keepProven(sentence, wide).dropped === 0;
        if (!fine) dropped += 1;
        return fine;
      })
      .join(' '),
  );
  return { text: lines.join('\n').trim(), dropped };
}
