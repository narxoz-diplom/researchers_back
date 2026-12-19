"""Every method against the same calculation in R (reference.R) and the checks around it."""

import json
import os

import numpy as np
import pandas as pd
import pytest

import basic
import cfa
import common
import data
import models
import pls
import qualitative
import scales
from common import LabError

HERE = os.path.dirname(os.path.abspath(__file__))
with open(f'{HERE}/reference.json') as file:
    R = json.load(file)
QUESTIONS = [f'q{i}' for i in range(1, 9)]


@pytest.fixture
def q():
    return pd.read_csv(f'{HERE}/scales.csv').assign(part=[1, 2, 3] * 80)


@pytest.fixture
def panel():
    return pd.read_csv(f'{HERE}/panel.csv')


def cell(result, table, column, row=0):
    found = next(t for t in result['tables'] if column in t['columns'] and table in t['title'])
    return float(found['rows'][row][found['columns'].index(column)].replace('< ', '').split(' ')[0])


def near(seen, wanted, gap=0.006):
    assert np.allclose(seen, wanted, atol=gap), (seen, wanted)


def test_means(q):
    t = basic.ttest(q, 'independent', 'y', 'sex')
    near([cell(t, 't-тест', c) for c in ('t', 'df', 'p')], R['ttest'][:3])
    a = basic.anova(q, 'y', 'part')
    near([cell(a, 'ANOVA', 'F'), cell(a, 'ANOVA', 'p')], R['anova'])
    two = basic.anova(q, 'y', 'part', 'sex')
    near([cell(two, 'ANOVA', 'F', i) for i in range(3)], R['anova2'])


def test_unequal_variances_take_welch():
    r = np.random.default_rng(1)
    df = pd.DataFrame({'v': np.r_[r.normal(0, 1, 60), r.normal(0, 6, 60), r.normal(5, 6, 60)], 'g': np.repeat(['a', 'b', 'c'], 60)})
    result = basic.anova(df, 'v', 'g')
    assert 'Уэлч' in result['title'] and 'Games–Howell' in result['summary'][1]


def test_categories_and_ranks(q):
    c = basic.chi_square(q, 'ok', 'sex')
    near([cell(c, 'Хи', 'χ²'), cell(c, 'Хи', 'p')], R['chi'])
    near(cell(c, 'Фишер', 'p'), R['fisher'])
    near(cell(basic.nonparametric(q, 'mannwhitney', 'y', 'sex'), 'Манн', 'p'), R['mw'])
    near(cell(basic.nonparametric(q, 'kruskal', 'y', 'part'), 'Краскел', 'Статистика'), R['kruskal'])
    near(cell(basic.nonparametric(q, 'friedman', columns=QUESTIONS[:3]), 'Фридман', 'Статистика'), R['friedman'])
    near(cell(basic.nonparametric(q, 'wilcoxon', columns=['q1', 'q2']), 'Уилкоксон', 'p'), R['wilcoxon'])
    near(cell(basic.correlation(q, ['q1', 'q5'], 'spearman'), 'Жұп', 'ρ'), R['spearman'])


def test_regression(q):
    m = models.linear(q, 'y', ['q1', 'q5', 'sex'])
    near([cell(m, 'Коэфф', 'b', i) for i in range(4)], R['lm'])
    m = models.logistic(q, 'ok', ['q1', 'q5', 'sex'])
    near([cell(m, 'Коэфф', 'b', i) for i in range(4)], R['logit'])


def test_panel(panel):
    m = models.panel(panel, 'y', ['x1', 'x2'], 'id', 'yr')
    near([cell(m, 'Бекітілген', 'b', i) for i in range(2)], R['within'])
    near([cell(m, 'Бекітілген', 'SE', i) for i in range(2)], R['within_se'])
    tests = next(t for t in m['tables'] if 'тесттері' in t['title'])['rows']
    near([float(tests[0][1].split('= ')[1]), float(tests[1][1].split('= ')[1])], [R['pool_f'], R['lm_test']])


def test_scales(q):
    a = scales.reliability(q, QUESTIONS[:4])
    near([cell(a, 'Шкала', 'α'), cell(a, 'Шкала', 'ω')], [R['alpha'], R['omega']])
    near([cell(a, 'Сұрақ', 'Түзетілген байланыс', i) for i in range(4)], R['drop'])
    f = scales.efa(q, QUESTIONS)
    rows = f['tables'][0]['rows']
    near(sorted((max(abs(float(v.split()[0])) for v in r[1:3]) for r in rows), reverse=True), R['efa'])
    near(float(f['tables'][2]['rows'][0][2]), R['phi'])
    kmo, sphericity = (next(c['text'] for c in f['checks'] if name in c['name']) for name in ('KMO', 'Бартлетт'))
    near(float(kmo.split(';')[0]), R['kmo'])
    assert f'{R["bartlett"]:.2f}' in sphericity


def block(name, items):
    return {'name': name, 'items': items}


def test_pls(q):
    model = {
        'constructs': [block('A', QUESTIONS[:4]), block('B', QUESTIONS[4:]), block('Y', ['y'])],
        'paths': [{'from': 'A', 'to': 'B'}, {'from': 'A', 'to': 'Y'}, {'from': 'B', 'to': 'Y'}],
        'moderations': [{'predictor': 'A', 'moderator': 'B', 'to': 'Y'}],
    }
    m = pls.pls(q, model, rounds=400)
    paths = {r[0]: float(r[1]) for r in next(t for t in m['tables'] if t['title'] == 'Құрылымдық модель')['rows']}
    near([paths[k] for k in ('A → B', 'A → Y', 'B → Y', 'A × B → Y')], R['pls'], 0.001)
    near([cell(m, 'Өлшеу', c) for c in ('α', 'rho_A', 'CR', 'AVE')], R['pls_rel'], 0.001)
    near(cell(m, 'HTMT', 'A'), R['htmt'], 0.001)
    assert any('A → B → Y' in s and 'медиация' in s for s in m['summary'])
    with pytest.raises(LabError):
        pls.pls(q, {**model, 'paths': [*model['paths'], {'from': 'Y', 'to': 'A'}]}, rounds=10)


def test_cfa(q, tmp_path, monkeypatch):
    """Against the structure the sample was drawn from and R's own output, seen once by eye."""
    monkeypatch.chdir(tmp_path)
    m = cfa.cfa(q, [block('A', QUESTIONS[:4]), block('B', QUESTIONS[4:])])
    near([cell(m, 'Сәйкестік', c) for c in ('χ²', 'CFI', 'SRMR')], [20.34, 0.998, 0.028], 0.02)
    near([cell(m, 'жүктемелер', 'λ', i) for i in range(8)], [0.861, 0.643, 0.712, 0.609, 0.803, 0.746, 0.631, 0.815], 0.003)


def test_honest_refusals(q):
    few = q.head(3)
    for wrong in (
        lambda: basic.ttest(few, 'independent', 'y', 'sex'),
        lambda: basic.ttest(q, 'independent', 'y', 'part'),
        lambda: basic.correlation(q, ['q1', 'sex']),
        lambda: basic.descriptive(q, ['nothing']),
        lambda: models.linear(q.assign(copy=q.q1 * 2), 'y', ['q1', 'copy']),
        lambda: models.logistic(q, 'y', ['q1']),
        lambda: scales.efa(q, QUESTIONS, 7),
    ):
        with pytest.raises(LabError):
            wrong()


def test_reading():
    df, _labels, _values = data.read('аты;балл\nАйша;3,5\nДамир;4,25\n;\n'.encode('cp1251'), 'csv')
    assert list(df.columns) == ['аты', 'балл'] and df['балл'].tolist() == [3.5, 4.25]
    profile = data.profile(pd.DataFrame({'пошта': ['a@b.kz', 'c@d.kz'], 'жсн': ['900101300123', '010203500456']}), {}, {})
    assert [c['personal'] for c in profile['columns']] == ['email', 'iin']
    names = pd.DataFrame({'Аты-жөні': ['Айгүл', 'Ерлан'], 'ФИО': ['А. Б.', 'В. Г.'], 'name_code': ['x', 'y'], 'Топ': ['А', 'Б']})
    assert [data.personal(names[c]) for c in names] == ['name', 'name', None, None]
    with pytest.raises(LabError):
        data.read(b'\x00\x01garbage', 'xlsx')


def test_cleaning():
    df = pd.DataFrame({'a': [1.0, 1.0, np.nan, 5.0, 4.0], 'b': [1, 1, 2, 3, 4]})
    out, log = data.transform(df, [{'op': 'duplicates'}, {'op': 'fillMean', 'columns': ['a']}, {'op': 'reverse', 'columns': ['b']}])
    assert len(out) == 4 and out['b'].tolist() == [4, 3, 2, 1] and len(log) == 3
    assert out['a'].tolist() == pytest.approx([1, 10 / 3, 5, 4])


def test_quotes_must_be_in_the_text():
    parts = ['Маған онлайн сабақ ұнады, бірақ интернет нашар.', 'Интернет жиі үзіледі.', 'Мұғалім жақсы түсіндірді.']
    themes = [
        {'name': 'Техника', 'codes': [{'name': 'Байланыс', 'quotes': [
            {'segment': 1, 'text': 'интернет нашар', 'mood': 'negative'},
            {'segment': 1, 'text': 'Интернет жиі үзіледі', 'mood': 'negative'},
            {'segment': 3, 'text': 'компьютер істен шықты', 'mood': 'negative'},
        ]}]}
    ]
    result = qualitative.code(parts, themes)
    assert result['tables'][0]['rows'][0][2] == '2' and [r[3] for r in result['tables'][2]['rows']] == ['1', '2']
    assert 'алынып тасталды: 1' in result['checks'][0]['text']
    with pytest.raises(LabError):
        qualitative.code(parts, [{'name': 'x', 'codes': [{'name': 'y', 'quotes': [{'segment': 1, 'text': 'мүлде жоқ'}]}]}])


def test_russian(q):
    common.set_lang('ru')
    try:
        assert basic.descriptive(q, ['y'])['title'] == 'Описательная статистика'
    finally:
        common.set_lang('kk')


def test_interval_of_d_always_exists():
    from scipy import stats

    for t, freedom in ((-4.74, 157.02), (13.7, 159), (0.0, 12), (-45, 800)):
        low, high = (basic.noncentral(t, freedom, share) for share in (0.975, 0.025))
        assert low < t < high
        near([stats.nct.cdf(t, freedom, low), stats.nct.cdf(t, freedom, high)], [0.975, 0.025])
