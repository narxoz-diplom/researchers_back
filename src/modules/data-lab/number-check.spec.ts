import type { LabResult } from './data-lab.types';
import { keepProven, keepProvenClaims, knownNumbers } from './number-check';

const result: LabResult = {
  title: 't-критерий',
  method: { name: 'Welch', why: '' },
  n: 160,
  checks: [],
  tables: [
    {
      title: '',
      columns: ['t', 'p', 'd', 'R²'],
      rows: [['2,347', '.021', '0.37', '0.284']],
      note: '',
    },
  ],
  charts: [],
  summary: ['M = 61.25'],
  recommendations: [],
  code: { python: '', r: '', spss: '' },
};
const known = knownNumbers(result);

describe('number check', () => {
  it('keeps calculated numbers, rounded or as a share', () => {
    const text =
      'Айырма маңызды: t = 2.35, p = .021. Модель дисперсияның 28,4 %-ын түсіндіреді. Орташа 61,3 болды, n = 160.';
    expect(keepProven(text, known)).toEqual({ text, dropped: 0 });
  });

  it('drops a sentence with a number that was not calculated', () => {
    const out = keepProven(
      'Различие значимо, p = .021. Эффект велик, d = 0.95. Выборка: 160.',
      known,
    );
    expect(out.text).toBe('Различие значимо, p = .021. Выборка: 160.');
    expect(out.dropped).toBe(1);
  });

  it('lets a talk explain methods but not invent statistics', () => {
    const out = keepProvenClaims(
      'Нужно от 100 до 200 анкет. Порог: α ≥ 0.70. У вас r = 0.61.\n1. Проверьте нормальность.',
      known,
    );
    expect(out.text).toBe(
      'Нужно от 100 до 200 анкет. Порог: α ≥ 0.70.\n1. Проверьте нормальность.',
    );
    expect(out.dropped).toBe(1);
  });
});
