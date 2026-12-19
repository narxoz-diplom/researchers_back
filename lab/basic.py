"""Description of the data, comparison of groups, relations between two variables."""

import itertools

import numpy as np
import pandas as pd
from scipy import stats

from common import (
    BLUE,
    NOT_CAUSAL,
    LabError,
    _,
    chart,
    check,
    ci,
    complete,
    method,
    need,
    normality,
    num,
    numeric,
    outlier_check,
    p_cell,
    p_text,
    plt,
    q,
    qs,
    small_sample,
    spss,
    stars,
    table,
    unit,
    vary,
)


def key(value):
    return str(int(value)) if isinstance(value, float) and value.is_integer() else str(value)


def grouped(df, value, group, checks, least=2, most=None):
    need(df, [value, group])
    if value == group:
        raise LabError(_('Екі бірдей айнымалы таңдалды.', 'Выбрана одна и та же переменная дважды.'))
    data = numeric(df, [value]).assign(**{'_g': df[group]})
    data = complete(data, 4, checks)
    names = data['_g'].map(key)
    groups = {name: part.to_numpy() for name, part in data[value].groupby(names, sort=True)}
    if len(groups) < least or (most and len(groups) > most):
        wanted = f'{least}' if least == most else f'{least}+'
        raise LabError(
            _(
                f'«{group}» айнымалысында {len(groups)} топ бар, ал бұл тестке {wanted} керек.',
                f'В «{group}» групп: {len(groups)}, а этому тесту нужно: {wanted}.',
            )
        )
    if len(groups) > 20:
        raise LabError(_('Топ саны тым көп (20-дан артық).', 'Слишком много групп (больше 20).'))
    tiny = ', '.join(name for name, v in groups.items() if len(v) < 2)
    if tiny:
        raise LabError(_(f'Мына топта бір ғана бақылау бар: {tiny}.', f'В группе только одно наблюдение: {tiny}.'))
    if all(np.ptp(v) == 0 for v in groups.values()):
        raise LabError(_('Топтардың ішінде мәндер мүлде өзгермейді.', 'Внутри групп значения совсем не меняются.'))
    return groups


def mean_ci(v):
    half = stats.t.ppf(0.975, len(v) - 1) * stats.sem(v) if len(v) > 1 else np.nan
    return ci(v.mean() - half, v.mean() + half)


def ci_name():
    return _('M үшін 95% CI', '95% CI для M')


def group_table(value, groups):
    return table(
        _(f'«{value}» бойынша топтар', f'Группы по «{value}»'),
        [_('Топ', 'Группа'), 'n', 'M', 'SD', 'Mdn', ci_name()],
        [[g, len(v), num(v.mean()), num(v.std(ddof=1)), num(np.median(v)), mean_ci(v)] for g, v in groups.items()],
    )


def box(value, groups):
    figure, axes = plt.subplots(figsize=(max(4, 1.1 * len(groups) + 2), 3.4))
    boxes = axes.boxplot(list(groups.values()), tick_labels=[g[:18] for g in groups], patch_artist=True, showmeans=True)
    for patch in boxes['boxes']:
        patch.set(facecolor=BLUE, alpha=0.25)
    axes.set_ylabel(value[:50])
    return chart(_('Топтардың таралуы (үшбұрыш — орташа мән)', 'Распределение по группам (треугольник — среднее)'), figure)


def normal_groups(groups, checks):
    good = True
    for name, v in groups.items():
        fits, found = normality(v) if len(v) >= 3 else (False, f'n = {len(v)}')
        good &= fits
        checks.append(check(_(f'Қалыпты таралу: {name}', f'Нормальность: {name}'), 'ok' if fits else 'warn', found))
    return good


def levene(groups, checks):
    w, p = stats.levene(*groups.values(), center='median')
    rest = sum(map(len, groups.values())) - len(groups)
    checks.append(
        check(
            _('Дисперсиялар теңдігі', 'Равенство дисперсий'),
            'ok' if p >= 0.05 else 'warn',
            f'Brown–Forsythe F({len(groups) - 1}, {rest}) = {num(w)}, {p_text(p)}',
        )
    )
    return p >= 0.05


def d_size(d):
    d = abs(d)
    if d < 0.2:
        return _('елеусіз', 'незначительный')
    if d < 0.5:
        return _('шағын', 'малый')
    return _('орташа', 'средний') if d < 0.8 else _('үлкен', 'большой')


def verdict(p, yes, no):
    """No «there is no effect»: a large p only means it was not found."""
    if p < 0.05:
        return yes
    return no + _(' Бұл айырма мүлде жоқ дегенді білдірмейді.', ' Это не доказывает, что эффекта нет.')


def holm(values):
    order, result, highest = np.argsort(values), np.empty(len(values)), 0.0
    for rank, index in enumerate(order):
        highest = max(highest, min(1.0, values[index] * (len(values) - rank)))
        result[index] = highest
    return result


# ---------------------------------------------------------------- description


def describe_numbers(df, data, numbers):
    rows = []
    for c in numbers:
        v = data[c].dropna().to_numpy()
        shape = [num(stats.skew(v, bias=False)), num(stats.kurtosis(v, bias=False))]
        middle = [num(x) for x in (v.mean(), v.std(ddof=1), np.median(v), v.min(), v.max())]
        rows.append([c, len(v), len(df) - len(v), *middle, *shape, mean_ci(v)])
    return table(
        _('Сипаттамалық статистика', 'Описательная статистика'),
        [_('Айнымалы', 'Переменная'), 'n', _('Бос', 'Пропуски'), 'M', 'SD', 'Mdn', 'Min', 'Max']
        + [_('Асимметрия', 'Асимметрия'), _('Эксцесс', 'Эксцесс'), ci_name()],
        rows,
        _(
            'M — орташа мән, SD — стандартты ауытқу, Mdn — медиана.',
            'M — среднее, SD — стандартное отклонение, Mdn — медиана.',
        ),
    )


def histograms(data, numbers):
    shown = numbers[:9]
    wide = min(3, len(shown))
    tall = -(-len(shown) // wide)
    figure, axes = plt.subplots(tall, wide, figsize=(3.1 * wide, 2.4 * tall), squeeze=False)
    for axis, c in itertools.zip_longest(axes.flat, shown):
        if c is None:
            axis.axis('off')
            continue
        different = data[c].nunique()
        axis.hist(data[c].dropna(), bins='auto' if different > 12 else different, color=BLUE, alpha=0.75)
        axis.set_title(c[:32], fontsize=9)
    figure.tight_layout()
    return chart(_('Гистограммалар', 'Гистограммы'), figure)


def descriptive(df, columns):
    need(df, columns)
    if not columns:
        raise LabError(_('Кемінде бір айнымалы таңдаңыз.', 'Выберите хотя бы одну переменную.'))
    tables, charts, summary = [], [], []
    numbers = [c for c in columns if pd.api.types.is_numeric_dtype(df[c]) and df[c].nunique() > 1]
    words = [c for c in columns if c not in numbers]
    blank = int(df[columns].isna().sum().sum())
    checks = [
        check(
            _('Бос мәндер', 'Пропуски'),
            'info' if blank else 'ok',
            _(
                f'Барлығы {blank}. Әр айнымалы өзінің толық мәндерімен есептелді.',
                f'Всего {blank}. Каждая переменная посчитана по своим заполненным значениям.',
            )
            if blank
            else _('Бос мән жоқ.', 'Пропусков нет.'),
        )
    ]
    if numbers:
        data = numeric(df, numbers)
        tables.append(describe_numbers(df, data, numbers))
        checks.append(outlier_check(data))
        charts.append(histograms(data, numbers))
        for c in numbers[:12]:
            v = data[c].dropna()
            summary.append(f'{c}: M = {num(v.mean())}, SD = {num(v.std())}, n = {len(v)}.')
    for c in words[:12]:
        counts = df[c].dropna().map(key).value_counts()
        total, top = int(counts.sum()), counts.head(15)
        rows = [[name[:60], n, f'{n / total:.1%}'] for name, n in top.items()]
        if len(counts) > 15:
            rest = int(counts.iloc[15:].sum())
            rows.append([_('Қалғандары', 'Остальные'), rest, f'{rest / total:.1%}'])
        tables.append(table(c, [_('Мән', 'Значение'), 'n', '%'], rows))
        if len(top) > 1:
            figure, axis = plt.subplots(figsize=(5, 0.32 * len(top) + 0.8))
            axis.barh([n[:30] for n in top.index][::-1], top.to_numpy()[::-1], color=BLUE, alpha=0.8)
            charts.append(chart(c, figure))
        summary.append(f'{c}: {top.index[0][:60]} — {top.iloc[0]} ({top.iloc[0] / total:.1%}), n = {total}.')
    name = _('Сипаттамалық статистика', 'Описательная статистика')
    syntax = []
    if numbers:
        listed = ' '.join(map(spss, numbers))
        syntax.append(f'DESCRIPTIVES VARIABLES={listed}\n  /STATISTICS=MEAN STDDEV MIN MAX SKEWNESS KURTOSIS.')
    if words:
        syntax.append(f'FREQUENCIES VARIABLES={" ".join(map(spss, words))}.')
    return {
        'title': name,
        'method': method(
            name,
            _(
                'Кез келген талдаудың алғашқы қадамы: деректің орталығын, шашырауын және таралу пішінін көрсетеді.',
                'Первый шаг любого анализа: показывает центр, разброс и форму распределения данных.',
            ),
        ),
        'n': len(df),
        'checks': checks,
        'tables': tables,
        'charts': charts,
        'summary': summary,
        'recommendations': [
            _(
                'Асимметриясы үлкен айнымалыға орташа мәннің орнына медиананы көрсеткен дұрыс.',
                'Для сильно асимметричных переменных вместо среднего лучше приводить медиану.',
            )
        ],
        'code': {
            'python': f'df[[{qs(columns)}]].describe(include="all").T',
            'r': f'summary(df[c({qs(columns)})])',
            'spss': '\n'.join(syntax),
        },
    }


# ---------------------------------------------------------------- correlation


def correlation_pairs(data, columns, kind):
    function, pairs = stats.pearsonr if kind == 'pearson' else stats.spearmanr, []
    for a, b in itertools.combinations(columns, 2):
        both = data[[a, b]].dropna()
        n = len(both)
        if n < 4 or both[a].nunique() < 2 or both[b].nunique() < 2:
            raise LabError(
                _(f'«{a}» мен «{b}» қатар толтырылған жол аз.', f'Мало строк, где заполнены и «{a}», и «{b}».')
            )
        r, p = function(both[a], both[b])
        # Fisher's z for Pearson, Bonett & Wright (2000) for Spearman.
        error = np.sqrt((1 if kind == 'pearson' else 1 + r * r / 2) / (n - 3))
        z = np.arctanh(np.clip(r, -0.999999, 0.999999))
        low, high = np.tanh(z - 1.959964 * error), np.tanh(z + 1.959964 * error)
        pairs.append({'a': a, 'b': b, 'r': r, 'p': p, 'n': n, 'ci': ci(low, high, fmt=unit)})
    for pair, adjusted in zip(pairs, holm([x['p'] for x in pairs])):
        pair['holm'] = adjusted
    return pairs


def correlation(df, columns, kind='auto'):
    if len(columns) < 2:
        raise LabError(_('Кемінде екі айнымалы таңдаңыз.', 'Выберите не меньше двух переменных.'))
    data = numeric(df, columns)
    vary(data)
    checks, odd = [outlier_check(data)], []
    for c in columns:
        fits, found = normality(data[c].dropna())
        if not fits:
            odd.append(c)
        if len(checks) <= 12:
            checks.append(check(_(f'Қалыпты таралу: {c}', f'Нормальность: {c}'), 'ok' if fits else 'warn', found))
    if kind in ('pearson', 'spearman'):
        why = _('Әдісті өзіңіз таңдадыңыз.', 'Метод выбран вами.')
        if kind == 'pearson' and odd:
            listed = ', '.join(odd[:5])
            why += _(
                f' Назар аударыңыз: {listed} қалыпты таралмаған, Спирменмен салыстырыңыз.',
                f' Обратите внимание: {listed} — распределение не нормальное, сравните со Спирменом.',
            )
    elif odd or any(data[c].nunique() <= 5 for c in columns):
        kind = 'spearman'
        why = _(
            'Кейбір айнымалының таралуы қалыптыдан алшақ немесе мәндері аз, сондықтан рангтік коэффициент алынды.',
            'У части переменных распределение далеко от нормального или мало значений, поэтому взят ранговый коэффициент.',
        )
    else:
        kind = 'pearson'
        why = _(
            'Айнымалылар үздіксіз әрі таралуы қалыптыға жақын.',
            'Переменные непрерывны и близки к нормальному распределению.',
        )
    pairs = correlation_pairs(data, columns, kind)
    grid = {frozenset((x['a'], x['b'])): x for x in pairs}
    symbol = 'r' if kind == 'pearson' else 'ρ'
    name = (
        _('Пирсон корреляциясы', 'Корреляция Пирсона')
        if kind == 'pearson'
        else _('Спирмен корреляциясы', 'Корреляция Спирмена')
    )
    matrix = []
    for i, c in enumerate(columns):
        cells = [grid[frozenset((c, other))] for other in columns[:i]]
        row = [unit(x['r']) + stars(x['p']) for x in cells]
        blanks = [''] * (len(columns) - i - 1)
        matrix.append([f'{i + 1}. {c}', num(data[c].mean()), num(data[c].std()), *row, '—', *blanks])
    tables = [
        table(
            name,
            [_('Айнымалы', 'Переменная'), 'M', 'SD'] + [str(i + 1) for i in range(len(columns))],
            matrix,
            '* p < .05, ** p < .01, *** p < .001.',
        ),
        table(
            _('Жұптар бойынша', 'По парам'),
            [_('Жұп', 'Пара'), symbol, '95% CI', 'p', _('p (Холм)', 'p (Холм)'), 'n'],
            [
                [f'{x["a"]} – {x["b"]}', unit(x['r']), x['ci'], p_cell(x['p']), p_cell(x['holm']), x['n']]
                for x in pairs
            ],
            _(
                'Холм түзетуі бірнеше тексеруден болатын жалған нәтижені азайтады.',
                'Поправка Холма снижает число ложных находок при множестве проверок.',
            ),
        ),
    ]
    summary = []
    for x in sorted(pairs, key=lambda item: -abs(item['r']))[:8]:
        size = abs(x['r'])
        power = _('әлсіз', 'слабая') if size < 0.3 else _('орташа', 'умеренная') if size < 0.5 else _('күшті', 'сильная')
        sign = _('оң', 'положительная') if x['r'] > 0 else _('теріс', 'отрицательная')
        freedom = f'({x["n"] - 2})' if kind == 'pearson' else ''
        stat = f'{symbol}{freedom} = {unit(x["r"])}, {p_text(x["p"])}, 95% CI {x["ci"]}'
        pair = f'{x["a"]} – {x["b"]}'
        summary.append(
            _(f'{pair}: {power} {sign} байланыс, {stat}.', f'{pair}: {power} {sign} связь, {stat}.')
            if x['holm'] < 0.05
            else _(f'{pair}: маңызды байланыс табылмады, {stat}.', f'{pair}: значимая связь не найдена, {stat}.')
        )
    checks.append(small_sample(min(x['n'] for x in pairs), 30))
    listed = ' '.join(map(spss, columns))
    return {
        'title': name,
        'method': method(name, why),
        'n': int(data.dropna(how='all').shape[0]),
        'checks': [c for c in checks if c],
        'tables': tables,
        'charts': correlation_charts(data, columns, grid),
        'summary': summary,
        'recommendations': [_(*NOT_CAUSAL)],
        'code': {
            'python': f'df[[{qs(columns)}]].corr(method="{kind}")',
            'r': f'cor(df[c({qs(columns)})], method = "{kind}", use = "pairwise.complete.obs")',
            'spss': f'CORRELATIONS\n  /VARIABLES={listed}\n  /PRINT=TWOTAIL\n  /MISSING=PAIRWISE.'
            if kind == 'pearson'
            else f'NONPAR CORR\n  /VARIABLES={listed}\n  /PRINT=SPEARMAN TWOTAIL\n  /MISSING=PAIRWISE.',
        },
    }


def correlation_charts(data, columns, grid):
    values = [[1.0 if a == b else grid[frozenset((a, b))]['r'] for b in columns] for a in columns]
    size = max(3.4, 0.55 * len(columns) + 1.6)
    figure, axis = plt.subplots(figsize=(size, size * 0.85))
    image = axis.imshow(values, vmin=-1, vmax=1, cmap='RdBu_r')
    axis.set_xticks(range(len(columns)), [c[:16] for c in columns], rotation=45, ha='right')
    axis.set_yticks(range(len(columns)), [c[:16] for c in columns])
    if len(columns) <= 12:
        for i, j in itertools.product(range(len(columns)), repeat=2):
            shade = 'white' if abs(values[i][j]) > 0.6 else 'black'
            axis.text(j, i, '1' if i == j else unit(values[i][j]), ha='center', va='center', fontsize=8, color=shade)
    figure.colorbar(image, shrink=0.8)
    charts = [chart(_('Корреляция картасы', 'Карта корреляций'), figure)]
    if len(columns) == 2:
        figure, axis = plt.subplots(figsize=(4.4, 3.4))
        axis.scatter(data[columns[0]], data[columns[1]], s=14, alpha=0.5, color=BLUE)
        axis.set(xlabel=columns[0][:40], ylabel=columns[1][:40])
        charts.append(chart(_('Шашырау диаграммасы', 'Диаграмма рассеяния'), figure))
    return charts


# ---------------------------------------------------------------- two means


def noncentral(t, freedom, share):
    """The shift of a noncentral t at which t sits on the given share: exact limits of Cohen's d."""
    from scipy.optimize import brentq

    def gap(shift):
        below = stats.nct.cdf(t, freedom, shift)
        # SciPy gives nan far in the tails, where the answer is plainly one or nothing.
        return (float(shift < t) if np.isnan(below) else below) - share

    return brentq(gap, t - abs(t) - 12, t + abs(t) + 12)


def ttest(df, design, value, group=None, second=None, mu=0.0):
    checks = []
    if design == 'paired':
        if not second or second == value:
            raise LabError(_('Екінші өлшемді таңдаңыз.', 'Выберите второе измерение.'))
        data = complete(numeric(df, [value, second]), 3, checks)
        x, y = data[value].to_numpy(), data[second].to_numpy()
        groups, gap = {value: x, second: y}, x - y
        name = _('Жұптық t-тест', 'Парный t-тест')
        why = _('Бір адамдардың екі өлшемі салыстырылады.', 'Сравниваются два измерения у одних и тех же людей.')
        code = (
            f'stats.ttest_rel(df[{q(value)}], df[{q(second)}], nan_policy="omit")',
            f't.test(df[[{q(value)}]], df[[{q(second)}]], paired = TRUE)',
            f'T-TEST PAIRS={spss(value)} WITH {spss(second)} (PAIRED).',
        )
    elif design == 'one':
        mu = float(mu or 0)
        data = complete(numeric(df, [value]), 3, checks)
        groups = {value: data[value].to_numpy()}
        gap = groups[value] - mu
        name = _('Бір іріктемелі t-тест', 'Одновыборочный t-тест')
        why = _(
            f'Орташа мән белгілі {num(mu)} санымен салыстырылады.', f'Среднее сравнивается с известным числом {num(mu)}.'
        )
        code = (
            f'stats.ttest_1samp(df[{q(value)}].dropna(), {mu})',
            f't.test(df[[{q(value)}]], mu = {mu})',
            f'T-TEST\n  /TESTVAL={mu}\n  /VARIABLES={spss(value)}.',
        )
    else:
        if not group:
            raise LabError(_('Топ айнымалысын таңдаңыз.', 'Выберите группирующую переменную.'))
        groups, gap = grouped(df, value, group, checks, 2, 2), None
        name = _('Тәуелсіз іріктемелерге t-тест (Уэлч)', 't-тест для независимых выборок (Уэлч)')
        why = _(
            'Екі бөлек топтың орташа мәні салыстырылады. Уэлч нұсқасы дисперсиялар тең болмаса да дұрыс жұмыс істейді.',
            'Сравниваются средние двух разных групп. Вариант Уэлча верен и при неравных дисперсиях.',
        )
        one, two = groups
        code = (
            f'a, b = (df.loc[df[{q(group)}].astype(str) == g, {q(value)}] for g in ({q(one)}, {q(two)}))\n'
            'stats.ttest_ind(a, b, equal_var=False, nan_policy="omit")',
            f't.test(df[[{q(value)}]] ~ df[[{q(group)}]])',
            f'T-TEST GROUPS={spss(group)}({one} {two})\n  /VARIABLES={spss(value)}.',
        )
    if gap is not None:
        if np.ptp(gap) == 0:
            raise LabError(
                _('Айырма барлық жолда бірдей, тест мүмкін емес.', 'Разность одинакова во всех строках, тест невозможен.')
            )
        fits, found = normality(gap)
        checks.append(check(_('Айырманың қалыпты таралуы', 'Нормальность разностей'), 'ok' if fits else 'warn', found))
        t, p = stats.ttest_1samp(gap, 0)
        n = smallest = len(gap)
        freedom, difference, scale = n - 1, gap.mean(), 1 / np.sqrt(n)
        half = stats.t.ppf(0.975, freedom) * stats.sem(gap)
        d, symbol = difference / gap.std(ddof=1), 'dz' if design == 'paired' else 'd'
        d_freedom = freedom
    else:
        a, b = groups.values()
        fits = normal_groups(groups, checks)
        levene(groups, checks)
        test = stats.ttest_ind(a, b, equal_var=False)
        t, p, freedom, difference = test.statistic, test.pvalue, test.df, a.mean() - b.mean()
        limits = test.confidence_interval()
        half = (limits.high - limits.low) / 2
        n, smallest, d_freedom = len(a) + len(b), min(len(a), len(b)), len(a) + len(b) - 2
        d = difference / np.sqrt(((len(a) - 1) * a.var(ddof=1) + (len(b) - 1) * b.var(ddof=1)) / d_freedom)
        scale, symbol = np.sqrt(1 / len(a) + 1 / len(b)), 'd'
    d_ci = ci(*(noncentral(d / scale, d_freedom, share) * scale for share in (0.975, 0.025)))
    freedom_text = num(freedom, 0 if float(freedom).is_integer() else 2)
    stat = f't({freedom_text}) = {num(t)}, {p_text(p)}, {symbol} = {num(d)}, 95% CI {d_ci}'
    checks.append(small_sample(smallest, 30))
    recommendations = []
    if not fits and smallest < 30:
        recommendations.append(
            _(
                'Іріктеме шағын әрі таралуы қалыпты емес: нәтижені Манн–Уитни немесе Уилкоксон тестімен тексеріңіз.',
                'Выборка мала и распределена не нормально: перепроверьте тестом Манна–Уитни или Уилкоксона.',
            )
        )
    if gap is None:
        recommendations.append(_(*NOT_CAUSAL))
    return {
        'title': name,
        'method': method(name, why),
        'n': n,
        'checks': [c for c in checks if c],
        'tables': [
            group_table(value, groups),
            table(
                name,
                [_('Айырма', 'Разность'), '95% CI', 't', 'df', 'p', f'Cohen {symbol}', f'95% CI ({symbol})'],
                [[num(difference), ci(difference - half, difference + half), num(t), freedom_text, p_cell(p), num(d), d_ci]],
            ),
        ],
        'charts': [box(value, groups)],
        'summary': [
            verdict(
                p,
                _(
                    f'Айырма статистикалық маңызды: {stat}. Әсер мөлшері {d_size(d)}.',
                    f'Разница статистически значима: {stat}. Размер эффекта {d_size(d)}.',
                ),
                _(
                    f'Статистикалық маңызды айырма табылмады: {stat}.',
                    f'Статистически значимая разница не найдена: {stat}.',
                ),
            )
        ],
        'recommendations': recommendations,
        'code': {'python': 'from scipy import stats\n' + code[0], 'r': code[1], 'spss': code[2]},
    }


# ---------------------------------------------------------------- several means


def anova(df, value, group, second=None):
    if second:
        return two_way(df, value, group, second)
    from statsmodels.stats.multicomp import pairwise_tukeyhsd
    from statsmodels.stats.oneway import anova_oneway

    checks = []
    groups = grouped(df, value, group, checks, 2)
    fits = normal_groups(groups, checks)
    equal = levene(groups, checks)
    variance = 'equal' if equal else 'unequal'
    arrays = list(groups.values())
    if any(np.ptp(a) == 0 for a in arrays):
        raise LabError(
            _('Бір топтың ішінде барлық мән бірдей, ANOVA мүмкін емес.', 'Внутри одной группы все значения одинаковы, ANOVA невозможен.')
        )
    everything, count = np.concatenate(arrays), [len(a) for a in arrays]
    total, k = len(everything), len(arrays)
    between = sum(len(a) * (a.mean() - everything.mean()) ** 2 for a in arrays)
    within = sum(((a - a.mean()) ** 2).sum() for a in arrays)
    test = anova_oneway(arrays, use_var=variance, welch_correction=not equal)
    f, p = float(test.statistic), float(test.pvalue)
    digits = 0 if equal else 2
    first, rest = (num(float(x), digits) for x in (test.df_num, test.df_denom))
    eta = between / (between + within)
    error = within / (total - k)
    omega = max(0.0, (between - (k - 1) * error) / (between + within + error))
    name = (
        _('Бір факторлы дисперсиялық талдау (ANOVA)', 'Однофакторный дисперсионный анализ (ANOVA)')
        if equal
        else _('Уэлч ANOVA', 'ANOVA Уэлча')
    )
    posthoc = 'Tukey HSD' if equal else 'Games–Howell'
    pairs = pairwise_tukeyhsd(everything, np.repeat(list(groups), count), use_var=variance)
    pair_rows, different = [], []
    for (a, b), gap, (low, high), p_pair in zip(
        itertools.combinations(pairs.groupsunique, 2), pairs.meandiffs, pairs.confint, pairs.pvalues
    ):
        pair_rows.append([f'{a} – {b}', num(-gap), ci(-high, -low), p_cell(p_pair)])
        if p_pair < 0.05:
            different.append(f'{a} – {b}')
    stat = f'F({first}, {rest}) = {num(f)}, {p_text(p)}, η² = {unit(eta)}, ω² = {unit(omega)}'
    checks.append(small_sample(min(count), 15))
    summary = [
        verdict(
            p,
            _(
                f'Топтардың орташа мәндері статистикалық маңызды ерекшеленеді: {stat}.',
                f'Средние групп статистически значимо различаются: {stat}.',
            ),
            _(
                f'Топтар арасында статистикалық маңызды айырма табылмады: {stat}.',
                f'Статистически значимых различий между группами не найдено: {stat}.',
            ),
        )
    ]
    if p < 0.05:
        listed = '; '.join(different[:10])
        summary.append(
            _(f'{posthoc}: ерекшеленетін жұптар — {listed}.', f'{posthoc}: различаются пары — {listed}.')
            if different
            else _(f'{posthoc}: жеке жұптардың айырмасы маңызды емес.', f'{posthoc}: отдельные пары значимо не различаются.')
        )
    recommendations = [_(*NOT_CAUSAL)]
    if not fits and min(count) < 30:
        recommendations.insert(
            0,
            _(
                'Таралу қалыпты емес: нәтижені Краскел–Уоллис тестімен салыстырыңыз.',
                'Распределение не нормальное: сравните результат с тестом Краскела–Уоллиса.',
            ),
        )
    why = _('Бірнеше топтың орташа мәні салыстырылады.', 'Сравниваются средние нескольких групп.')
    if not equal:
        why += _(
            ' Дисперсиялар тең емес, сондықтан Уэлч түзетуі мен Games–Howell алынды.',
            ' Дисперсии не равны, поэтому взяты поправка Уэлча и Games–Howell.',
        )
    return {
        'title': name,
        'method': method(name, why),
        'n': total,
        'checks': [c for c in checks if c],
        'tables': [
            group_table(value, groups),
            table(name, ['F', 'df1', 'df2', 'p', 'η²', 'ω²'], [[num(f), first, rest, p_cell(p), unit(eta, 3), unit(omega, 3)]]),
            table(
                _(f'Жұптық салыстыру ({posthoc})', f'Попарные сравнения ({posthoc})'),
                [_('Жұп', 'Пара'), _('Айырма', 'Разность'), '95% CI', 'p'],
                pair_rows,
            ),
        ],
        'charts': [box(value, groups)],
        'summary': summary,
        'recommendations': recommendations,
        'code': {
            'python': 'from statsmodels.stats.oneway import anova_oneway\n'
            f'd = df[[{qs([value, group])}]].dropna()\n'
            f'anova_oneway(d[{q(value)}], d[{q(group)}], use_var="{variance}")',
            'r': f'oneway.test(df[[{q(value)}]] ~ df[[{q(group)}]], var.equal = {str(equal).upper()})',
            'spss': f'ONEWAY {spss(value)} BY {spss(group)}\n  /STATISTICS DESCRIPTIVES HOMOGENEITY WELCH\n'
            f'  /POSTHOC={"TUKEY" if equal else "GH"} ALPHA(0.05).',
        },
    }


def two_way(df, value, first, second):
    import statsmodels.api as sm
    import statsmodels.formula.api as smf

    need(df, [value, first, second])
    if len({value, first, second}) < 3:
        raise LabError(_('Үш бөлек айнымалы керек.', 'Нужны три разные переменные.'))
    checks = []
    data = numeric(df, [value]).rename(columns={value: 'y'}).assign(a=df[first], b=df[second])
    data = complete(data, 8, checks)
    data = data.assign(a=data['a'].map(key), b=data['b'].map(key))
    cells = data.groupby(['a', 'b'])['y'].agg(['count', 'mean', 'std'])
    sizes = data['a'].nunique(), data['b'].nunique()
    if min(sizes) < 2 or sizes[0] * sizes[1] > 60:
        raise LabError(
            _(
                'Әр факторда кемінде екі деңгей болуы керек, бәрі 60 ұяшықтан аспасын.',
                'В каждом факторе нужно не меньше двух уровней, а ячеек — не больше 60.',
            )
        )
    if len(cells) < sizes[0] * sizes[1] or cells['count'].min() < 2:
        raise LabError(
            _(
                'Факторлардың кейбір қиылысында дерек жоқ не біреу ғана.',
                'В некоторых сочетаниях факторов нет данных или только одно наблюдение.',
            )
        )
    model = smf.ols('y ~ C(a, Sum) * C(b, Sum)', data).fit()
    result = sm.stats.anova_lm(model, typ=3).drop(index='Intercept')
    error, rest = result.loc['Residual', 'sum_sq'], int(model.df_resid)
    groups = {f'{a} / {b}': part.to_numpy() for (a, b), part in data.groupby(['a', 'b'])['y']}
    fits, found = normality(model.resid)
    checks.append(check(_('Қалдықтардың қалыпты таралуы', 'Нормальность остатков'), 'ok' if fits else 'warn', found))
    levene(groups, checks)
    rows, summary = [], []
    for name, row in zip([first, second, f'{first} × {second}'], result.drop(index='Residual').to_dict('records')):
        partial, p = row['sum_sq'] / (row['sum_sq'] + error), row['PR(>F)']
        rows.append([name, num(row['sum_sq']), int(row['df']), num(row['F']), p_cell(p), unit(partial, 3)])
        stat = f'F({int(row["df"])}, {rest}) = {num(row["F"])}, {p_text(p)}, η²p = {unit(partial)}'
        summary.append(
            _(f'{name}: әсері маңызды, {stat}.', f'{name}: эффект значим, {stat}.')
            if p < 0.05
            else _(f'{name}: маңызды әсер табылмады, {stat}.', f'{name}: значимый эффект не найден, {stat}.')
        )
    rows.append([_('Қалдық', 'Остаток'), num(error), rest, '', '', ''])
    figure, axis = plt.subplots(figsize=(5, 3.4))
    for b, part in cells['mean'].unstack('b').items():
        axis.plot(part.index, part.to_numpy(), marker='o', label=b[:24])
    axis.set(xlabel=first[:40], ylabel=value[:40])
    axis.legend(title=second[:24], fontsize=8)
    title = _('Екі факторлы ANOVA', 'Двухфакторный ANOVA')
    return {
        'title': title,
        'method': method(
            title + _(' (III типті квадраттар қосындысы)', ' (суммы квадратов III типа)'),
            _(
                'Екі фактордың жеке және бірлескен әсері тексеріледі.',
                'Проверяется влияние двух факторов по отдельности и вместе.',
            ),
        ),
        'n': len(data),
        'checks': checks,
        'tables': [
            table(
                _('Ұяшықтар', 'Ячейки'),
                [first, second, 'n', 'M', 'SD'],
                [[a, b, int(r['count']), num(r['mean']), num(r['std'])] for (a, b), r in cells.iterrows()],
            ),
            table(title, [_('Көз', 'Источник'), 'SS', 'df', 'F', 'p', 'η²p'], rows),
        ],
        'charts': [chart(_('Өзара әрекет графигі', 'График взаимодействия'), figure)],
        'summary': summary,
        'recommendations': [
            _(
                'Өзара әрекет маңызды болса, әр факторды жеке емес, график бойынша бірге түсіндіріңіз.',
                'Если взаимодействие значимо, толкуйте факторы вместе, по графику, а не по отдельности.',
            ),
            _(*NOT_CAUSAL),
        ],
        'code': {
            'python': 'import statsmodels.api as sm, statsmodels.formula.api as smf\n'
            f'd = df[[{qs([value, first, second])}]].dropna().set_axis(["y", "a", "b"], axis=1)\n'
            'm = smf.ols("y ~ C(a, Sum) * C(b, Sum)", d).fit()\nsm.stats.anova_lm(m, typ=3)',
            'r': f'd <- setNames(na.omit(df[c({qs([value, first, second])})]), c("y", "a", "b"))\n'
            'd$a <- factor(d$a); d$b <- factor(d$b)\n'
            'm <- lm(y ~ a * b, d, contrasts = list(a = "contr.sum", b = "contr.sum"))\ndrop1(m, . ~ ., test = "F")',
            'spss': f'UNIANOVA {spss(value)} BY {spss(first)} {spss(second)}\n  /METHOD=SSTYPE(3)\n'
            '  /PRINT=ETASQ HOMOGENEITY DESCRIPTIVE\n'
            f'  /DESIGN={spss(first)} {spss(second)} {spss(first)}*{spss(second)}.',
        },
    }


# ---------------------------------------------------------------- categories


def cramer_interval(chi, freedom, n, least):
    """Noncentral chi-square, inverted (Smithson, 2003)."""
    from scipy.optimize import brentq

    limits = []
    for share in (0.975, 0.025):
        if stats.chi2.cdf(chi, freedom) < share:
            limits.append(0.0)
            continue
        shift = brentq(lambda x: stats.ncx2.cdf(chi, freedom, x) - share, 1e-9, 5 * chi + 100)
        limits.append(min(1.0, np.sqrt((shift + freedom) / (n * least))))
    return limits


def chi_square(df, row, column):
    need(df, [row, column])
    if row == column:
        raise LabError(_('Екі бөлек айнымалы таңдаңыз.', 'Выберите две разные переменные.'))
    checks = []
    data = complete(df[[row, column]], 5, checks)
    counts = pd.crosstab(data[row].map(key), data[column].map(key))
    if min(counts.shape) < 2 or max(counts.shape) > 30:
        raise LabError(
            _(
                'Әр айнымалыда 2-ден 30-ға дейін санат болуы керек.',
                'В каждой переменной должно быть от 2 до 30 категорий.',
            )
        )
    chi, p, freedom, expected = stats.chi2_contingency(counts, correction=False)
    n, low = int(counts.to_numpy().sum()), float((expected < 5).mean())
    least = min(counts.shape) - 1
    v = np.sqrt(chi / n / least)
    enough = low <= 0.2 and expected.min() >= 1
    checks.append(
        check(
            _('Күтілетін жиіліктер', 'Ожидаемые частоты'),
            'ok' if enough else 'warn',
            _(
                f'5-тен аз ұяшықтар: {low:.0%}, ең кішісі {num(expected.min())}.',
                f'Ячеек меньше 5: {low:.0%}, наименьшая {num(expected.min())}.',
            ),
        )
    )
    spread = expected * np.outer(1 - counts.sum(axis=1) / n, 1 - counts.sum(axis=0) / n)
    residuals = (counts - expected) / np.sqrt(spread)
    stat = f'χ²({freedom}, N = {n}) = {num(chi)}, {p_text(p)}, V = {unit(v)}'
    corner, names = f'{row} \\ {column}', list(counts.columns)
    v_ci = ci(*cramer_interval(chi, freedom, n, least), fmt=unit)
    tables = [
        table(
            _('Жиіліктер (жол бойынша %)', 'Частоты (% по строке)'),
            [corner, *names, _('Барлығы', 'Всего')],
            [[i, *(f'{c} ({c / r.sum():.1%})' for c in r), int(r.sum())] for i, r in counts.iterrows()],
        ),
        table(
            _('Хи-квадрат тесті', 'Тест хи-квадрат'),
            ['χ²', 'df', 'p', 'Cramér V', '95% CI (V)', 'N'],
            [[num(chi), freedom, p_cell(p), unit(v, 3), v_ci, n]],
        ),
        table(
            _('Түзетілген стандартты қалдықтар', 'Скорректированные стандартизованные остатки'),
            [corner, *names],
            [[i, *(num(x) for x in r)] for i, r in residuals.iterrows()],
            _('|z| > 1,96 ұяшық күтілгеннен ерекшеленеді.', 'Ячейка с |z| > 1,96 отличается от ожидаемой.'),
        ),
    ]
    exact = ''
    if counts.shape == (2, 2):
        odds, p_exact = stats.fisher_exact(counts)
        title = _('Фишердің дәл тесті', 'Точный тест Фишера')
        tables.append(table(title, ['OR', 'p'], [[num(odds), p_cell(p_exact)]]))
        if expected.min() < 5:
            p = p_exact
            exact = _(
                f' Жиіліктер аз болғандықтан Фишер тестіне сүйеніңіз: {p_text(p_exact)}.',
                f' Из-за малых частот опирайтесь на тест Фишера: {p_text(p_exact)}.',
            )
    figure, axis = plt.subplots(figsize=(max(4.2, 0.8 * len(counts) + 2), 3.4))
    shares = counts.div(counts.sum(axis=1), axis=0).mul(100)
    shares.plot.bar(stacked=True, ax=axis, rot=0 if len(counts) < 6 else 45)
    axis.set(ylabel='%', xlabel=row[:40])
    axis.legend(title=column[:24], bbox_to_anchor=(1, 1), fontsize=8)
    recommendations = [_(*NOT_CAUSAL)]
    if not enough and counts.shape != (2, 2):
        recommendations.insert(
            0,
            _(
                'Күтілетін жиілігі аз ұяшық көп: мағынасы жақын санаттарды біріктіріңіз.',
                'Много ячеек с малой ожидаемой частотой: объедините близкие по смыслу категории.',
            ),
        )
    name = _('Хи-квадрат тәуелсіздік тесті', 'Тест независимости хи-квадрат')
    return {
        'title': name,
        'method': method(
            name, _('Екі санаттық айнымалының байланысы тексеріледі.', 'Проверяется связь двух категориальных переменных.')
        ),
        'n': n,
        'checks': checks,
        'tables': tables,
        'charts': [chart(_('Үлестер', 'Доли'), figure)],
        'summary': [
            verdict(
                p,
                _(f'Байланыс статистикалық маңызды: {stat}.', f'Связь статистически значима: {stat}.'),
                _(
                    f'Статистикалық маңызды байланыс табылмады: {stat}.',
                    f'Статистически значимая связь не найдена: {stat}.',
                ),
            )
            + exact
        ],
        'recommendations': recommendations,
        'code': {
            'python': 'from scipy import stats\n'
            f'stats.chi2_contingency(pd.crosstab(df[{q(row)}], df[{q(column)}]), correction=False)',
            'r': f'chisq.test(table(df[[{q(row)}]], df[[{q(column)}]]), correct = FALSE)',
            'spss': f'CROSSTABS\n  /TABLES={spss(row)} BY {spss(column)}\n  /STATISTICS=CHISQ PHI\n'
            '  /CELLS=COUNT EXPECTED ROW ASRESID.',
        },
    }


# ---------------------------------------------------------------- ranks


def rank_rows(groups, paired):
    arrays = list(groups.values())
    if paired:
        means = stats.rankdata(np.column_stack(arrays), axis=1).mean(axis=0)
    else:
        means = [part.mean() for part in split_ranks(arrays)]
    return [[name, len(v), num(np.median(v)), num(stats.iqr(v)), num(m)] for (name, v), m in zip(groups.items(), means)]


def split_ranks(arrays):
    return np.split(stats.rankdata(np.concatenate(arrays)), np.cumsum([len(a) for a in arrays])[:-1])


def dunn(groups):
    arrays, names = list(groups.values()), list(groups)
    everything, parts = np.concatenate(arrays), split_ranks(arrays)
    n = len(everything)
    ties = np.unique(everything, return_counts=True)[1].astype(float)
    spread = n * (n + 1) / 12 - (ties**3 - ties).sum() / (12 * (n - 1))
    pairs = list(itertools.combinations(range(len(arrays)), 2))
    z = [
        (parts[i].mean() - parts[j].mean()) / np.sqrt(spread * (1 / len(parts[i]) + 1 / len(parts[j])))
        for i, j in pairs
    ]
    adjusted = holm([2 * stats.norm.sf(abs(x)) for x in z])
    return [[f'{names[i]} – {names[j]}', num(x), p_cell(h)] for (i, j), x, h in zip(pairs, z, adjusted)]


def nonparametric(df, design, value=None, group=None, columns=None):
    checks, posthoc, columns = [], [], columns or []
    paired = design in ('wilcoxon', 'friedman')
    if paired:
        if len(columns) < 3 if design == 'friedman' else len(columns) != 2:
            raise LabError(
                _(
                    'Уилкоксонға 2 өлшем, Фридманға кемінде 3 өлшем таңдаңыз.',
                    'Для Уилкоксона выберите 2 измерения, для Фридмана — не меньше 3.',
                )
            )
        data = complete(numeric(df, columns), 5, checks)
        groups, value = {c: data[c].to_numpy() for c in columns}, ', '.join(columns)
    else:
        if not value or not group:
            raise LabError(_('Сандық айнымалы мен топты таңдаңыз.', 'Выберите числовую переменную и группу.'))
        groups = grouped(df, value, group, checks, 2, 2 if design == 'mannwhitney' else None)
    arrays = list(groups.values())
    biserial = _('r (рангтік-бисериалды)', 'r (рангово-бисериальный)')
    freedom = len(arrays) - 1
    if design == 'mannwhitney':
        a, b = arrays
        u, p = stats.mannwhitneyu(a, b)
        n, effect, effect_name = len(a) + len(b), 2 * u / (len(a) * len(b)) - 1, biserial
        name = _('Манн–Уитни U тесті', 'U-тест Манна–Уитни')
        why = _(
            'Екі тәуелсіз топ рангтер арқылы салыстырылады, қалыпты таралу талап етілмейді.',
            'Две независимые группы сравниваются по рангам, нормальность не нужна.',
        )
        stat, row = f'U = {num(u, 1)}, {p_text(p)}, r = {unit(effect)}', [num(u, 1), '—']
        one, two = groups
        code = (
            f'a, b = (df.loc[df[{q(group)}].astype(str) == g, {q(value)}].dropna() for g in ({q(one)}, {q(two)}))\n'
            'stats.mannwhitneyu(a, b)',
            f'wilcox.test(df[[{q(value)}]] ~ df[[{q(group)}]])',
            f'NPAR TESTS\n  /M-W={spss(value)} BY {spss(group)}({one} {two}).',
        )
    elif design == 'wilcoxon':
        a, b = arrays
        gap = (a - b)[a != b]
        if len(gap) == 0:
            raise LabError(_('Екі өлшем толық бірдей.', 'Два измерения полностью совпадают.'))
        w, p = stats.wilcoxon(a, b)
        order = stats.rankdata(np.abs(gap))
        n, effect, effect_name = len(a), (order * np.sign(gap)).sum() / order.sum(), biserial
        name = _('Уилкоксон тесті', 'Тест Уилкоксона')
        why = _(
            'Бір адамдардың екі өлшемі рангтер арқылы салыстырылады.',
            'Два измерения одних и тех же людей сравниваются по рангам.',
        )
        stat, row = f'W = {num(w, 1)}, {p_text(p)}, r = {unit(effect)}', [num(w, 1), '—']
        one, two = columns
        code = (
            f'd = df[[{qs(columns)}]].dropna()\nstats.wilcoxon(d[{q(one)}], d[{q(two)}])',
            f'wilcox.test(df[[{q(one)}]], df[[{q(two)}]], paired = TRUE)',
            f'NPAR TESTS\n  /WILCOXON={spss(one)} WITH {spss(two)} (PAIRED).',
        )
    elif design == 'kruskal':
        h, p = stats.kruskal(*arrays)
        n = sum(map(len, arrays))
        effect, effect_name = h / (n - 1), 'ε²'
        name = _('Краскел–Уоллис тесті', 'Тест Краскела–Уоллиса')
        why = _(
            'Бірнеше тәуелсіз топ рангтер арқылы салыстырылады.', 'Несколько независимых групп сравниваются по рангам.'
        )
        stat, row = f'H({freedom}) = {num(h)}, {p_text(p)}, ε² = {unit(effect)}', [num(h), freedom]
        posthoc = dunn(groups)
        code = (
            f'stats.kruskal(*(g.dropna() for _, g in df.groupby({q(group)})[{q(value)}]))',
            f'kruskal.test(df[[{q(value)}]] ~ df[[{q(group)}]])',
            f'NPAR TESTS\n  /K-W={spss(value)} BY {spss(group)}(1 {len(groups)}).',
        )
    else:
        chi, p = stats.friedmanchisquare(*arrays)
        n = len(arrays[0])
        effect, effect_name = chi / (n * freedom), _('Кендалл W', 'W Кендалла')
        name = _('Фридман тесті', 'Тест Фридмана')
        why = _(
            'Бір адамдардың үш не одан көп өлшемі салыстырылады.',
            'Сравниваются три и более измерений одних и тех же людей.',
        )
        stat, row = f'χ²F({freedom}) = {num(chi)}, {p_text(p)}, W = {unit(effect)}', [num(chi), freedom]
        pairs = list(itertools.combinations(columns, 2))
        raw = [stats.wilcoxon(groups[a], groups[b]).pvalue if np.any(groups[a] != groups[b]) else 1.0 for a, b in pairs]
        posthoc = [[f'{a} – {b}', '', p_cell(h)] for (a, b), h in zip(pairs, holm(raw))]
        code = (
            f'stats.friedmanchisquare(*df[[{qs(columns)}]].dropna().T.to_numpy())',
            f'friedman.test(as.matrix(na.omit(df[c({qs(columns)})])))',
            f'NPAR TESTS\n  /FRIEDMAN={" ".join(map(spss, columns))}.',
        )
    tables = [
        table(
            _('Топтар', 'Группы'),
            [_('Топ', 'Группа'), 'n', 'Mdn', 'IQR', _('Орташа ранг', 'Средний ранг')],
            rank_rows(groups, paired),
        ),
        table(name, [_('Статистика', 'Статистика'), 'df', 'p', effect_name], [[*row, p_cell(p), unit(effect, 3)]]),
    ]
    if posthoc:
        kind = _('Данн', 'Данн') if design == 'kruskal' else _('Уилкоксон', 'Уилкоксон')
        title = _(f'Жұптық салыстыру ({kind}, Холм түзетуі)', f'Попарные сравнения ({kind}, поправка Холма)')
        tables.append(table(title, [_('Жұп', 'Пара'), 'z', 'p'], posthoc))
    checks.append(small_sample(min(map(len, arrays)), 10))
    return {
        'title': name,
        'method': method(name, why),
        'n': n,
        'checks': [c for c in checks if c],
        'tables': tables,
        'charts': [box(value[:40], groups)],
        'summary': [
            verdict(
                p,
                _(f'Айырма статистикалық маңызды: {stat}.', f'Различие статистически значимо: {stat}.'),
                _(
                    f'Статистикалық маңызды айырма табылмады: {stat}.',
                    f'Статистически значимых различий не найдено: {stat}.',
                ),
            )
        ],
        'recommendations': [
            _(
                'Мақалада орташа мәннің орнына медиана мен IQR келтіріңіз.',
                'В статье вместо среднего приводите медиану и IQR.',
            )
        ],
        'code': {'python': 'from scipy import stats\n' + code[0], 'r': code[1], 'spss': code[2]},
    }
