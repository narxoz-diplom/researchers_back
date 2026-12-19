import {
  asList,
  asNumber,
  asRecord,
  asText,
  oneOf,
} from '../../common/utils/json-shape';
import { MAX_CODE_LENGTH, STATISTICS_KINDS } from './data-lab.constants';
import type { LabOffer, LabProfile } from './data-lab.types';

const KINDS = [...STATISTICS_KINDS, 'python', 'r'] as const;
const NEEDS: Record<string, string[]> = {
  descriptive: ['columns'],
  correlation: ['columns'],
  ttest: ['value'],
  anova: ['value', 'group'],
  chi_square: ['value', 'group'],
  nonparametric: [],
  regression: ['value', 'columns'],
  logistic: ['value', 'columns'],
  panel: ['value', 'columns', 'entity', 'time'],
  learning: ['value', 'columns'],
  reliability: ['columns'],
  efa: ['columns'],
  pca: ['columns'],
  cluster: ['columns'],
  cfa: ['factors'],
  pls: ['constructs', 'paths'],
  kappa: ['value', 'group'],
};

/** Keeps the offers of AI that can really be run on this file. */
export function toOffers(
  data: unknown,
  profile: LabProfile | null,
  isPro: boolean,
): LabOffer[] {
  if (profile?.kind !== 'table') return [];
  const known = new Set(
    profile.columns.filter((c) => !c.personal).map((c) => c.name),
  );
  return asList(data)
    .map(asRecord)
    .flatMap((raw): LabOffer[] => {
      const kind = oneOf(KINDS, raw.analysis);
      const why = asText(raw.why).slice(0, 500);
      if (!kind) return [];
      if (kind === 'python' || kind === 'r') {
        const code = asText(raw.code).replace(/^```\w*\n|\n?```$/g, '');
        return isPro && code && code.length <= MAX_CODE_LENGTH
          ? [{ kind, params: { code }, why }]
          : [];
      }
      const params = toParams(raw, known, kind);
      return params ? [{ kind, params, why }] : [];
    })
    .slice(0, 3);
}

function toParams(
  raw: Record<string, unknown>,
  known: Set<string>,
  kind: string,
): Record<string, unknown> | null {
  const params: Record<string, unknown> = {};
  const names = (value: unknown) => asList(value).map(asText).filter(Boolean);

  const columns = names(raw.columns);
  if (columns.some((name) => !known.has(name))) return null;
  if (columns.length) params.columns = [...new Set(columns)];
  for (const field of ['value', 'group', 'second', 'entity', 'time']) {
    const name = asText(raw[field]);
    if (!name) continue;
    if (!known.has(name)) return null;
    params[field] = name;
  }
  for (const field of ['design', 'method']) {
    const text = asText(raw[field]);
    if (text) params[field] = text.slice(0, 30);
  }
  for (const field of ['mu', 'count']) {
    const number = asNumber(raw[field]);
    if (number !== null) params[field] = number;
  }
  const blocks = asList(raw.blocks).map(asRecord);
  if (blocks.length && (kind === 'pls' || kind === 'cfa')) {
    const clean = blocks.map((block) => ({
      name: asText(block.name).slice(0, 60),
      items: names(block.items),
      mode: block.mode === 'B' ? 'B' : 'A',
    }));
    if (clean.some((b) => !b.name || b.items.some((i) => !known.has(i)))) {
      return null;
    }
    params[kind === 'pls' ? 'constructs' : 'factors'] = clean;
    if (kind === 'pls') {
      const pick = (value: unknown, ...fields: string[]) =>
        asList(value)
          .map(asRecord)
          .map((item) =>
            Object.fromEntries(fields.map((f) => [f, asText(item[f])])),
          );
      params.paths = pick(raw.paths, 'from', 'to');
      params.moderations = pick(
        raw.moderations,
        'predictor',
        'moderator',
        'to',
      );
    }
  }
  return (NEEDS[kind] ?? []).every((field) => field in params) ? params : null;
}
