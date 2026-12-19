import type { LabColumn, LabProfile } from './data-lab.types';
import { toOffers } from './lab-offers';

const column = (name: string, personal: LabColumn['personal'] = null) =>
  ({
    name,
    label: '',
    type: 'numeric',
    missing: 0,
    unique: 9,
    personal,
  }) as LabColumn;
const profile: LabProfile = {
  kind: 'table',
  rows: 10,
  duplicates: 0,
  missingCells: 0,
  preview: [],
  columns: [column('a'), column('b'), column('c'), column('iin', 'iin')],
};

describe('toOffers', () => {
  it('keeps an offer with real columns only', () => {
    const offers = toOffers(
      [
        { analysis: 'regression', why: 'x', value: 'a', columns: ['b', 'c'] },
        { analysis: 'regression', why: 'x', value: 'a', columns: ['ghost'] },
        { analysis: 'correlation', why: 'x', columns: ['a', 'iin'] },
        { analysis: 'anova', why: 'x', value: 'a' },
        { analysis: 'magic', why: 'x' },
      ],
      profile,
      true,
    );
    expect(offers).toEqual([
      {
        kind: 'regression',
        params: { value: 'a', columns: ['b', 'c'] },
        why: 'x',
      },
    ]);
  });

  it('offers code only to PRO', () => {
    const raw = [
      { analysis: 'python', why: 'x', code: '```python\nprint(1)\n```' },
    ];
    expect(toOffers(raw, profile, false)).toEqual([]);
    expect(toOffers(raw, profile, true)[0].params).toEqual({
      code: 'print(1)',
    });
  });

  it('builds a path model', () => {
    const [offer] = toOffers(
      [
        {
          analysis: 'pls',
          why: '',
          blocks: [
            { name: 'X', items: ['a'], mode: 'A' },
            { name: 'Y', items: ['b', 'c'] },
          ],
          paths: [{ from: 'X', to: 'Y' }],
        },
      ],
      profile,
      true,
    );
    expect(offer.params).toEqual({
      constructs: [
        { name: 'X', items: ['a'], mode: 'A' },
        { name: 'Y', items: ['b', 'c'], mode: 'A' },
      ],
      paths: [{ from: 'X', to: 'Y' }],
      moderations: [],
    });
  });
});
