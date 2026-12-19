"""Questionnaires: reliability, factors, components, clusters."""

import numpy as np
import pandas as pd
from scipy import stats

from common import (
    BLUE,
    GREY,
    PALETTE,
    LabError,
    _,
    chart,
    check,
    ci,
    complete,
    method,
    num,
    numeric,
    p_text,
    plt,
    qs,
    small_sample,
    spss,
    table,
    unit,
    vary,
)


def items(df, columns, least, checks, rows=10):
    if len(columns) < least:
        raise LabError(_(f'Кемінде {least} айнымалы таңдаңыз.', f'Выберите не меньше {least} переменных.'))
    data = complete(numeric(df, columns), max(rows, len(columns) + 2), checks)
    vary(data)
    return data


def alpha_of(x):
    k = x.shape[1]
    return k / (k - 1) * (1 - x.var(axis=0, ddof=1).sum() / x.sum(axis=1).var(ddof=1))


def reliability(df, columns):
    checks = []
    data = items(df, columns, 2, checks)
    x, n, k = data.to_numpy(), len(data), len(columns)
    alpha = alpha_of(x)
    r = np.corrcoef(x.T)
    inter = r[np.triu_indices(k, 1)]
    standard = k * inter.mean() / (1 + (k - 1) * inter.mean())
    # Feldt (1965)
    low = 1 - (1 - alpha) * stats.f.ppf(0.975, n - 1, (n - 1) * (k - 1))
    high = 1 - (1 - alpha) * stats.f.ppf(0.025, n - 1, (n - 1) * (k - 1))
    omega = None
    if k > 2:
        loadings = factor(r, 1)[0][:, 0]
        omega = loadings.sum() ** 2 / (loadings.sum() ** 2 + (1 - loadings**2).sum())
    total, rows, reverse, better = x.sum(axis=1), [], [], []
    for i, c in enumerate(columns):
        others = np.delete(x, i, axis=1)
        link = np.corrcoef(x[:, i], total - x[:, i])[0, 1]
        without = alpha_of(others) if k > 2 else np.nan
        rows.append([c, num(x[:, i].mean()), num(x[:, i].std(ddof=1)), unit(link, 3), unit(without, 3)])
        if link < 0:
            reverse.append(c)
        elif k > 2 and without > alpha + 0.01:
            better.append(c)
    if reverse:
        listed = ', '.join(reverse)
        checks.append(
            check(
                _('Сұрақтардың бағыты', 'Направление вопросов'),
                'fail',
                _(
                    f'Қалғандарымен теріс байланысты: {listed}. Кері сұрақ болса, шкаласын аударыңыз («Деректі өңдеу»).',
                    f'Отрицательно связаны с остальными: {listed}. Если это обратные вопросы, переверните шкалу («Обработка данных»).',
                ),
            )
        )
    checks.append(small_sample(n, 100))
    level = (
        _('өте жоғары, сұрақтар бірін-бірі қайталауы мүмкін', 'очень высокая, вопросы могут повторять друг друга')
        if alpha > 0.95
        else _('өте жақсы', 'отличная')
        if alpha >= 0.9
        else _('жақсы', 'хорошая')
        if alpha >= 0.8
        else _('жеткілікті', 'приемлемая')
        if alpha >= 0.7
        else _('жеткіліксіз', 'недостаточная')
    )
    stat = f'α = {unit(alpha)}, 95% CI {ci(low, high, fmt=unit)}' + (f', ω = {unit(omega)}' if omega else '')
    recommendations = []
    if better:
        listed = ', '.join(better)
        recommendations.append(
            _(
                f'Мына сұрақсыз α көтеріледі: {listed}. Алып тастау туралы шешімді мазмұнына қарап қабылдаңыз.',
                f'Без этих вопросов α выше: {listed}. Решайте об удалении по смыслу вопроса.',
            )
        )
    recommendations.append(
        _(
            'Жоғары α шкала бір ғана ұғымды өлшейді дегенді дәлелдемейді: оны факторлық талдаумен тексеріңіз.',
            'Высокая α не доказывает, что шкала измеряет одно понятие: проверьте это факторным анализом.',
        )
    )
    figure, axis = plt.subplots(figsize=(5, 0.32 * k + 0.9))
    links = [np.corrcoef(x[:, i], total - x[:, i])[0, 1] for i in range(k)]
    axis.barh([c[:32] for c in columns][::-1], links[::-1], color=[BLUE if v >= 0.3 else '#ef4444' for v in links[::-1]])
    axis.axvline(0.3, color=GREY, ls='--', lw=1)
    name = _('Сенімділік талдауы (Кронбах альфасы)', 'Анализ надёжности (альфа Кронбаха)')
    return {
        'title': name,
        'method': method(
            name,
            _('Шкаланың сұрақтары өзара қаншалықты үйлесетінін көрсетеді.', 'Показывает, насколько согласованы вопросы шкалы.'),
        ),
        'n': n,
        'checks': [c for c in checks if c],
        'tables': [
            table(
                _('Шкаланың сенімділігі', 'Надёжность шкалы'),
                ['α', '95% CI', _('Стандартталған α', 'Стандартизованная α'), 'ω', _('Орташа сұрақаралық r', 'Средняя r между вопросами'), _('Сұрақ', 'Вопросов'), 'n'],
                [[unit(alpha, 3), ci(low, high, 3, unit), unit(standard, 3), unit(omega, 3), unit(inter.mean(), 3), k, n]],
            ),
            table(
                _('Сұрақтар бойынша', 'По вопросам'),
                [_('Сұрақ', 'Вопрос'), 'M', 'SD', _('Түзетілген байланыс', 'Скорр. связь с итогом'), _('Сұрақсыз α', 'α без вопроса')],
                rows,
            ),
        ],
        'charts': [chart(_('Сұрақтың шкаламен байланысы (шек 0,3)', 'Связь вопроса со шкалой (порог 0,3)'), figure)],
        'summary': [_(f'Сенімділік {level}: {stat}, n = {n}.', f'Надёжность {level}: {stat}, n = {n}.')],
        'recommendations': recommendations,
        'code': {
            'python': f'x = df[[{qs(columns)}]].dropna()\nk = x.shape[1]\nk / (k - 1) * (1 - x.var().sum() / x.sum(axis=1).var())',
            'r': f'library(psych)\nalpha(df[c({qs(columns)})]); omega(df[c({qs(columns)})], nfactors = 1)',
            'spss': f'RELIABILITY\n  /VARIABLES={" ".join(map(spss, columns))}\n  /SCALE("Scale") ALL\n  /MODEL=ALPHA\n  /STATISTICS=DESCRIPTIVE SCALE CORR\n  /SUMMARY=TOTAL.',
        },
    }


# ---------------------------------------------------------------- factors


def factor(r, count, steps=500):
    """Minimum residuals: the same criterion as fa() in R's psych. Returns loadings and uniqueness."""
    from scipy.optimize import minimize

    k = len(r)
    start = np.clip(1 / np.diag(np.linalg.pinv(r)), 0.05, 0.95)

    def loadings(unique):
        values, vectors = np.linalg.eigh(r - np.diag(unique))
        values, vectors = values[::-1][:count], vectors[:, ::-1][:, :count]
        return vectors * np.sqrt(np.maximum(values, 0))

    def loss(unique):
        rest = r - (w := loadings(unique)) @ w.T
        np.fill_diagonal(rest, 0)
        return (rest**2).sum()

    found = minimize(loss, start, method='L-BFGS-B', bounds=[(0.005, 1)] * k, options={'maxiter': steps})
    w = loadings(found.x)
    w = w * np.where(w.sum(axis=0) < 0, -1, 1)
    return w, 1 - (w**2).sum(axis=1)


def varimax(w, steps=500):
    size = np.sqrt((w**2).sum(axis=1, keepdims=True))
    size[size == 0] = 1
    a, turn, last = w / size, np.eye(w.shape[1]), 0
    for _step in range(steps):
        b = a @ turn
        u, s, v = np.linalg.svd(a.T @ (b**3 - b * (b**2).mean(axis=0)))
        turn = u @ v
        if s.sum() < last * (1 + 1e-9):
            break
        last = s.sum()
    return (a @ turn) * size


def oblimin(w, steps=2000):
    """Direct quartimin by gradient projection (Bernaards & Jennrich, 2005)."""
    k = w.shape[1]
    turn, step = np.eye(k), 1.0

    def value(t):
        rotated = w @ np.linalg.inv(t).T
        square = rotated**2
        other = square @ (np.ones((k, k)) - np.eye(k))
        return rotated, (square * other).sum() / 4, rotated * other

    rotated, best, gradient = value(turn)
    for _step in range(steps):
        g = -(rotated.T @ gradient @ np.linalg.inv(turn)).T
        projected = g - turn * (turn * g).sum(axis=0)
        size = np.sqrt((projected**2).sum())
        if size < 1e-6:
            break
        step *= 2
        for _half in range(20):
            x = turn - step * projected
            candidate = x / np.sqrt((x**2).sum(axis=0))
            new, score, slope = value(candidate)
            if score < best - 0.5 * size**2 * step:
                break
            step /= 2
        turn, rotated, best, gradient = candidate, new, score, slope
    return rotated, turn.T @ turn


def parallel(x, seed=1, rounds=100):
    """Horn's parallel analysis: how many factors stand out of noise."""
    n, k = x.shape
    random = np.random.default_rng(seed)
    noise = [np.linalg.eigvalsh(np.corrcoef(random.normal(size=(n, k)).T))[::-1] for _round in range(rounds)]
    real, border = np.linalg.eigvalsh(np.corrcoef(x.T))[::-1], np.percentile(noise, 95, axis=0)
    above = real > border
    return real, border, max(1, int(k if above.all() else np.argmin(above)))


def suitability(x, r, checks):
    n, k = x.shape
    if np.linalg.eigvalsh(r).min() < 1e-8:
        raise LabError(
            _('Айнымалылардың бірі басқаларын толық қайталайды.', 'Одна из переменных полностью повторяет другие.')
        )
    inverse = np.linalg.inv(r)
    partial = -inverse / np.sqrt(np.outer(np.diag(inverse), np.diag(inverse)))
    off = ~np.eye(k, dtype=bool)
    kmo = (r[off] ** 2).sum() / ((r[off] ** 2).sum() + (partial[off] ** 2).sum())
    chi, freedom = -(n - 1 - (2 * k + 5) / 6) * np.linalg.slogdet(r)[1], k * (k - 1) // 2
    p = stats.chi2.sf(chi, freedom)
    checks += [
        check('KMO', 'ok' if kmo >= 0.6 else 'warn' if kmo >= 0.5 else 'fail', _(f'{unit(kmo)}; 0,6-дан жоғары болғаны жөн.', f'{unit(kmo)}; желательно выше 0,6.')),
        check(_('Бартлетт тесті', 'Тест Бартлетта'), 'ok' if p < 0.05 else 'fail', f'χ²({freedom}) = {num(chi)}, {p_text(p)}'),
        small_sample(n, max(100, 5 * k)),
    ]


def scree(real, border=None):
    figure, axis = plt.subplots(figsize=(4.6, 3.1))
    steps = range(1, len(real) + 1)
    axis.plot(steps, real, marker='o', ms=4, color=BLUE, label=_('Дерек', 'Данные'))
    if border is None:
        axis.axhline(1, color=GREY, ls='--', lw=1)
    else:
        axis.plot(steps, border, ls='--', color=GREY, label=_('Кездейсоқ дерек (95%)', 'Случайные данные (95%)'))
        axis.legend(fontsize=8)
    axis.set(xlabel=_('Нөмір', 'Номер'), ylabel=_('Меншікті мән', 'Собственное значение'))
    return chart(_('Меншікті мәндер графигі', 'График собственных значений'), figure)


def loading_rows(columns, w, last, bold=0.4):
    """Sorted so that the variables of one factor stand together."""
    main = np.abs(w).argmax(axis=1)
    order = sorted(range(len(columns)), key=lambda i: (main[i], -abs(w[i, main[i]])))
    return [[columns[i], *(f'{unit(v)}{" ◆" if abs(v) >= bold else ""}' for v in w[i]), unit(last[i])] for i in order]


def efa(df, columns, count=None, rotation='oblimin'):
    checks = []
    data = items(df, columns, 3, checks, 20)
    x = data.to_numpy()
    r = np.corrcoef(x.T)
    suitability(x, r, checks)
    real, border, advised = parallel(x)
    most = int(len(columns) + 0.5 - np.sqrt(2 * len(columns) + 0.25))
    chosen = int(count) if count else min(advised, max(1, most))
    if not 1 <= chosen <= max(1, most):
        raise LabError(
            _(f'{len(columns)} айнымалыға ең көбі {max(1, most)} фактор болады.', f'Для {len(columns)} переменных допустимо не больше {max(1, most)} факторов.')
        )
    w, unique = factor(r, chosen)
    phi = np.eye(chosen)
    if chosen > 1:
        if rotation == 'varimax':
            w = varimax(w)
        else:
            rotation = 'oblimin'
            w, phi = oblimin(w)
        sizes = np.diag(phi @ w.T @ w)
        order = np.argsort(sizes)[::-1]
        w, phi = w[:, order], phi[np.ix_(order, order)]
        sign = np.where(w.sum(axis=0) < 0, -1, 1)
        w, phi = w * sign, phi * np.outer(sign, sign)
    sizes = np.diag(phi @ w.T @ w)
    common = 1 - unique
    names = [f'F{i + 1}' for i in range(chosen)]
    low = [c for c, h in zip(columns, common) if h < 0.3]
    cross = [c for c, row in zip(columns, np.abs(w)) if (row >= 0.4).sum() > 1]
    if min(unique) < 0.01:
        checks.append(check(_('Хейвуд жағдайы', 'Случай Хейвуда'), 'fail', _('Бір айнымалының жүктемесі 1-ге жетті: фактор санын азайтыңыз.', 'Нагрузка одной переменной дошла до 1: уменьшите число факторов.')))
    note = _('◆ — |жүктеме| ≥ 0,40; h² — ортақ бөлігі.', '◆ — |нагрузка| ≥ 0,40; h² — общность.')
    tables = [
        table(_('Факторлық жүктемелер', 'Факторные нагрузки'), [_('Айнымалы', 'Переменная'), *names, 'h²'], loading_rows(columns, w, common), note),
        table(
            _('Факторлардың үлесі', 'Вклад факторов'),
            ['', *names],
            [[_('Квадраттар қосындысы', 'Сумма квадратов'), *(num(s) for s in sizes)], [_('Дисперсия үлесі', 'Доля дисперсии'), *(f'{s / len(columns):.1%}' for s in sizes)]],
        ),
    ]
    if chosen > 1 and rotation == 'oblimin':
        tables.append(table(_('Факторлар корреляциясы', 'Корреляции факторов'), ['', *names], [[a, *(unit(v) for v in row)] for a, row in zip(names, phi)]))
    recommendations = []
    if low:
        recommendations.append(_(f'Ортақ бөлігі аз (h² < 0,30): {", ".join(low)}. Қажеттігін қарап шығыңыз.', f'Низкая общность (h² < 0,30): {", ".join(low)}. Оцените, нужны ли они.'))
    if cross:
        recommendations.append(_(f'Бірнеше факторға жүктелген: {", ".join(cross)}.', f'Нагружены на несколько факторов: {", ".join(cross)}.'))
    recommendations.append(
        _('Табылған құрылымды басқа іріктемеде CFA арқылы растаңыз: дәл сол деректе растау дәлел болмайды.', 'Подтвердите найденную структуру с помощью CFA на другой выборке: проверка на тех же данных не доказательство.')
    )
    total = sizes.sum() / len(columns)
    name = _('Барлаушы факторлық талдау (EFA)', 'Эксплораторный факторный анализ (EFA)')
    how = _('параллель талдау', 'параллельный анализ') if not count else _('сіздің таңдауыңыз', 'ваш выбор')
    turn = rotation if chosen > 1 else 'none'
    return {
        'title': name,
        'method': method(
            f'{name}: minres' + (f', {rotation}' if chosen > 1 else ''),
            _('Көп сұрақтың артында тұрған аз ғана жасырын факторды іздейді.', 'Ищет немногие скрытые факторы, стоящие за многими вопросами.')
            + (_(' Oblimin факторлардың өзара байланысуына жол береді.', ' Oblimin допускает связь факторов между собой.') if turn == 'oblimin' else ''),
        ),
        'n': len(data),
        'checks': [c for c in checks if c],
        'tables': tables,
        'charts': [scree(real, border)],
        'summary': [
            _(f'Фактор саны: {chosen} ({how}), дисперсияның {total:.1%} түсіндіреді.', f'Число факторов: {chosen} ({how}), объясняют {total:.1%} дисперсии.'),
            *([] if advised == chosen else [_(f'Параллель талдау {advised} фактор ұсынады.', f'Параллельный анализ предлагает факторов: {advised}.')]),
        ],
        'recommendations': recommendations,
        'code': {
            'python': f'# pip install factor_analyzer\nfrom factor_analyzer import FactorAnalyzer\nfa = FactorAnalyzer({chosen}, method="minres", rotation={"None" if turn == "none" else repr(turn)}).fit(df[[{qs(columns)}]].dropna())\nfa.loadings_',
            'r': f'library(psych)\nfa.parallel(df[c({qs(columns)})], fa = "pc")\nfa(df[c({qs(columns)})], nfactors = {chosen}, fm = "minres", rotate = "{turn}")',
            'spss': f'FACTOR\n  /VARIABLES {" ".join(map(spss, columns))}\n  /PRINT INITIAL KMO EXTRACTION ROTATION\n  /PLOT EIGEN\n  /CRITERIA FACTORS({chosen})\n  /EXTRACTION ULS\n  /ROTATION {"VARIMAX" if turn == "varimax" else "NOROTATE" if turn == "none" else "OBLIMIN"}.',
        },
    }


def pca(df, columns, count=None):
    checks = []
    data = items(df, columns, 2, checks)
    x = data.to_numpy()
    r = np.corrcoef(x.T)
    suitability(x, r, checks)
    values, vectors = np.linalg.eigh(r)
    values, vectors = values[::-1], vectors[:, ::-1]
    chosen = min(int(count), len(columns)) if count else max(1, int((values > 1).sum()))
    w = vectors[:, :chosen] * np.sqrt(values[:chosen])
    w = w * np.where(w.sum(axis=0) < 0, -1, 1)
    share = values / len(columns)
    names = [f'PC{i + 1}' for i in range(chosen)]
    figure, axis = plt.subplots(figsize=(4.6, 3.4))
    z = (x - x.mean(axis=0)) / x.std(axis=0, ddof=1)
    scores = z @ vectors[:, :2]
    axis.scatter(scores[:, 0], scores[:, 1], s=12, alpha=0.45, color=BLUE)
    axis.set(xlabel=f'PC1 ({share[0]:.0%})', ylabel=f'PC2 ({share[1]:.0%})')
    name = _('Бас компоненттер әдісі (PCA)', 'Метод главных компонент (PCA)')
    total = share[:chosen].sum()
    return {
        'title': name,
        'method': method(
            name,
            _('Көп айнымалыны ақпараттың көбін сақтайтын аз компонентке жинайды. Айнымалылар стандартталды.', 'Сводит много переменных к немногим компонентам, сохраняя большую часть информации. Переменные стандартизованы.'),
        ),
        'n': len(data),
        'checks': [c for c in checks if c],
        'tables': [
            table(_('Түсіндірілген дисперсия', 'Объяснённая дисперсия'), [_('Компонент', 'Компонента'), _('Меншікті мән', 'Собственное значение'), '%', _('Жинақталған %', 'Накопленный %')], [[f'PC{i + 1}', num(v), f'{share[i]:.1%}', f'{share[: i + 1].sum():.1%}'] for i, v in enumerate(values[:15])]),
            table(_('Жүктемелер', 'Нагрузки'), [_('Айнымалы', 'Переменная'), *names, 'h²'], loading_rows(columns, w, (w**2).sum(axis=1)), '◆ — |·| ≥ 0,40.'),
        ],
        'charts': [scree(values), chart(_('Бақылаулар PC1–PC2 жазықтығында', 'Наблюдения в плоскости PC1–PC2'), figure)],
        'summary': [_(f'Компонент саны: {chosen}, жалпы дисперсияның {total:.1%} түсіндіреді.', f'Число компонент: {chosen}, объясняют {total:.1%} общей дисперсии.')],
        'recommendations': [_('Жасырын ұғымдарды іздесеңіз, PCA емес, EFA қолданыңыз.', 'Если вы ищете скрытые понятия, используйте EFA, а не PCA.')],
        'code': {
            'python': f'from sklearn.decomposition import PCA\nfrom sklearn.preprocessing import StandardScaler\npca = PCA({chosen}).fit(StandardScaler().fit_transform(df[[{qs(columns)}]].dropna()))\npca.explained_variance_ratio_',
            'r': f'p <- prcomp(na.omit(df[c({qs(columns)})]), scale. = TRUE)\nsummary(p); p$rotation',
            'spss': f'FACTOR\n  /VARIABLES {" ".join(map(spss, columns))}\n  /PRINT INITIAL KMO EXTRACTION\n  /CRITERIA FACTORS({chosen})\n  /EXTRACTION PC\n  /ROTATION NOROTATE.',
        },
    }


# ---------------------------------------------------------------- clusters


def cluster(df, columns, count=None, kind='kmeans'):
    from sklearn.cluster import AgglomerativeClustering, KMeans
    from sklearn.metrics import silhouette_score

    checks = []
    data = items(df, columns, 2, checks, 20)
    if len(data) > 5000 and kind == 'ward':
        raise LabError(_('Иерархиялық кластерлеуге ең көбі 5000 жол. k-means таңдаңыз.', 'Для иерархической кластеризации максимум 5000 строк. Выберите k-means.'))
    z = ((data - data.mean()) / data.std()).to_numpy()

    def split(k):
        if kind == 'ward':
            return AgglomerativeClustering(k).fit_predict(z)
        return KMeans(k, n_init=20, random_state=1).fit_predict(z)

    sample = min(len(z), 3000)
    tries = {}
    for k in range(2, min(8, len(z) // 5) + 1):
        tries[k] = silhouette_score(z, split(k), sample_size=sample, random_state=1)
    best = max(tries, key=tries.get)
    chosen = int(count) if count else best
    if not 2 <= chosen <= min(15, len(z) // 3):
        raise LabError(_('Кластер саны 2-ден 15-ке дейін болуы керек.', 'Число кластеров должно быть от 2 до 15.'))
    labels = split(chosen)
    order = pd.Series(labels).value_counts().index
    labels = pd.Series(labels).map({old: new + 1 for new, old in enumerate(order)}).to_numpy()
    quality = silhouette_score(z, labels, sample_size=sample, random_state=1)
    word = (
        _('айқын', 'чёткая') if quality > 0.5 else _('әлсіз', 'слабая') if quality > 0.25 else _('іс жүзінде жоқ', 'практически отсутствует')
    )
    checks.append(
        check(
            _('Силуэт', 'Силуэт'),
            'ok' if quality > 0.5 else 'warn' if quality > 0.25 else 'fail',
            _(f'{unit(quality)}: кластерлік құрылым {word}.', f'{unit(quality)}: кластерная структура {word}.'),
        )
    )
    groups = range(1, chosen + 1)
    sizes = [int((labels == g).sum()) for g in groups]
    rows = [[_('Саны', 'Размер'), *(f'{s} ({s / len(labels):.1%})' for s in sizes)]]
    for c in columns:
        rows.append([c, *(f'{num(data[c][labels == g].mean())} ({num(data[c][labels == g].std())})' for g in groups)])
    flat = z @ np.linalg.eigh(np.cov(z.T))[1][:, ::-1][:, :2]
    figure, axis = plt.subplots(figsize=(4.8, 3.5))
    for g in groups:
        axis.scatter(*flat[labels == g].T, s=13, alpha=0.6, label=str(g), color=PALETTE[(g - 1) % len(PALETTE)])
    axis.legend(title=_('Кластер', 'Кластер'), fontsize=8)
    axis.set(xlabel='PC1', ylabel='PC2')
    name = _('Кластерлік талдау', 'Кластерный анализ')
    algorithm = _('иерархиялық (Уорд)', 'иерархический (Уорд)') if kind == 'ward' else 'k-means'
    listed = ' '.join(map(spss, columns))
    return {
        'title': name,
        'method': method(
            f'{name}: {algorithm}',
            _('Ұқсас бақылауларды топтарға бөледі. Айнымалылар алдын ала стандартталды.', 'Делит похожие наблюдения на группы. Переменные предварительно стандартизованы.'),
        ),
        'n': len(data),
        'checks': [c for c in checks if c],
        'tables': [
            table(_('Кластерлер: M (SD)', 'Кластеры: M (SD)'), [_('Айнымалы', 'Переменная'), *groups], rows),
            table(_('Кластер санын таңдау', 'Выбор числа кластеров'), [_('Саны', 'Число'), _('Силуэт', 'Силуэт')], [[k, unit(v, 3)] for k, v in tries.items()]),
        ],
        'charts': [chart(_('Кластерлер бас компоненттер жазықтығында', 'Кластеры в плоскости главных компонент'), figure)],
        'summary': [
            _(f'Кластер саны: {chosen}, силуэт {unit(quality)}; құрылым {word}.', f'Число кластеров: {chosen}, силуэт {unit(quality)}; структура {word}.'),
            *([] if best == chosen else [_(f'Силуэт бойынша ең жақсысы — {best}.', f'Лучшее по силуэту число — {best}.')]),
        ],
        'recommendations': [
            _(
                'Кластерлеу топтарды әрқашан табады. Дәл осы айнымалылар бойынша ANOVA жасап, «айырма маңызды» деу дұрыс емес: кластер сол үшін құрылған.',
                'Кластеризация всегда находит группы. Проверять их ANOVA по этим же переменным некорректно: кластеры для того и построены.',
            )
        ],
        'code': {
            'python': 'from sklearn.cluster import AgglomerativeClustering, KMeans\nfrom sklearn.preprocessing import StandardScaler\n'
            f'z = StandardScaler().fit_transform(df[[{qs(columns)}]].dropna())\n'
            + (f'AgglomerativeClustering({chosen}).fit_predict(z)' if kind == 'ward' else f'KMeans({chosen}, n_init=20, random_state=1).fit_predict(z)'),
            'r': f'z <- scale(na.omit(df[c({qs(columns)})]))\n'
            + (f'cutree(hclust(dist(z), "ward.D2"), {chosen})' if kind == 'ward' else f'set.seed(1); kmeans(z, {chosen}, nstart = 20)'),
            'spss': f'CLUSTER {listed}\n  /METHOD WARD\n  /MEASURE=SEUCLID\n  /SAVE CLUSTER({chosen}).' if kind == 'ward' else f'QUICK CLUSTER {listed}\n  /CRITERIA=CLUSTER({chosen}) MXITER(100)\n  /PRINT INITIAL ANOVA.',
        },
    }
