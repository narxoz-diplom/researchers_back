"""PLS-SEM (Lohmöller's algorithm, path weighting) written out in numpy. Not SmartPLS: its own code."""

import time

import numpy as np
from scipy import stats

from common import (
    BLUE,
    GREY,
    NOT_CAUSAL,
    LabError,
    _,
    chart,
    check,
    ci,
    method,
    num,
    p_cell,
    p_text,
    plt,
    qs,
    small_sample,
    table,
    unit,
)
from scales import items

ROUNDS = 5000
# A large model gets fewer bootstrap samples rather than no answer; the report says how many.
SECONDS = 90


def model_of(params):
    """Checks the blocks and paths the user drew and puts the constructs in causal order."""
    blocks = {}
    for block in params.get('constructs') or []:
        name = str(block.get('name') or '').strip()
        listed = list(dict.fromkeys(block.get('items') or []))
        if not name or name in blocks:
            raise LabError(_('Конструкттардың атауы бос немесе қайталанады.', 'Названия конструктов пустые или повторяются.'))
        if not listed:
            raise LabError(_(f'«{name}» конструктына айнымалы қосыңыз.', f'Добавьте переменные в конструкт «{name}».'))
        blocks[name] = (listed, 'B' if block.get('mode') == 'B' else 'A')
    used = [i for listed, _mode in blocks.values() for i in listed]
    if len(used) != len(set(used)):
        raise LabError(_('Бір айнымалы екі конструктқа кірмеуі керек.', 'Одна переменная не может входить в два конструкта.'))
    paths = []
    for path in params.get('paths') or []:
        pair = (path.get('from'), path.get('to'))
        if pair[0] not in blocks or pair[1] not in blocks or pair[0] == pair[1]:
            raise LabError(_('Жолдың басы не соңы дұрыс емес.', 'Начало или конец пути указан неверно.'))
        if pair not in paths:
            paths.append(pair)
    if not paths:
        raise LabError(_('Конструкттар арасына кемінде бір жол қосыңыз.', 'Добавьте хотя бы один путь между конструктами.'))
    alone = [c for c in blocks if not any(c in p for p in paths)]
    if alone:
        raise LabError(_(f'«{alone[0]}» ешқандай жолға қосылмаған.', f'«{alone[0]}» не соединён ни одним путём.'))
    order, left = [], list(blocks)
    while left:
        ready = [c for c in left if not any(b == c and a in left for a, b in paths)]
        if not ready:
            raise LabError(_('Жолдар тұйық шеңбер құрайды, PLS-SEM бұған жол бермейді.', 'Пути образуют замкнутый круг, PLS-SEM этого не допускает.'))
        order += ready
        left = [c for c in left if c not in ready]
    moderations = []
    for m in params.get('moderations') or []:
        a, b, target = m.get('predictor'), m.get('moderator'), m.get('to')
        if (a, target) not in paths or b not in blocks or b in (a, target):
            raise LabError(_('Модерация тек бар жолға қойылады.', 'Модерация задаётся только для существующего пути.'))
        if (b, target) not in paths:
            raise LabError(
                _(f'Модератордың өз жолын да қосыңыз: {b} → {target}.', f'Добавьте и собственный путь модератора: {b} → {target}.')
            )
        moderations.append((a, b, target))
    return blocks, order, paths, moderations


def estimate(x, blocks, places, paths, moderations, steps=300, tolerance=1e-7):
    """x is standardized. Returns weights, loadings, scores, path coefficients and R²; None if it did not settle."""
    names, n = list(blocks), len(x)
    k = len(names)
    goes = np.zeros((k, k), bool)
    for a, b in paths:
        goes[names.index(a), names.index(b)] = True
    weights = {c: np.ones(len(places[c])) for c in names}

    def outer():
        scores = np.column_stack([x[:, places[c]] @ weights[c] for c in names])
        spread = scores.std(axis=0, ddof=1)
        if not np.all(spread > 1e-10):
            return None
        for c, s in zip(names, spread):
            weights[c] = weights[c] / s
        return scores / spread

    scores = outer()
    for _step in range(steps):
        if scores is None:
            return None
        r = scores.T @ scores / (n - 1)
        # Path weighting: regression on the predecessors, correlation with the successors.
        inner = np.where(goes.T, r, 0.0)
        for j in range(k):
            before = np.flatnonzero(goes[:, j])
            if len(before):
                inner[before, j] = np.linalg.lstsq(r[np.ix_(before, before)], r[before, j], rcond=None)[0]
        proxy = scores @ inner
        before_step = np.concatenate([weights[c] for c in names])
        for j, c in enumerate(names):
            block = x[:, places[c]]
            link = block.T @ proxy[:, j] / (n - 1)
            if blocks[c][1] == 'B':
                link = np.linalg.lstsq(block.T @ block / (n - 1), link, rcond=None)[0]
            weights[c] = link
        scores = outer()
        if np.abs(np.concatenate([weights[c] for c in names]) - before_step).max() < tolerance:
            break
    else:
        return None
    if scores is None:
        return None
    loadings = {}
    for j, c in enumerate(names):
        loadings[c] = x[:, places[c]].T @ scores[:, j] / (n - 1)
        if loadings[c].sum() < 0:
            scores[:, j], weights[c], loadings[c] = -scores[:, j], -weights[c], -loadings[c]
    frame = {c: scores[:, j] for j, c in enumerate(names)}
    for a, b, _target in moderations:
        # Two-stage approach: the product itself, not rescaled, so that simple slopes add up.
        product = frame[a] * frame[b]
        frame[f'{a} × {b}'] = product - product.mean()
    coefficients, r2 = {}, {}
    for c in names:
        sources = [a for a, b in paths if b == c] + [f'{a} × {b}' for a, b, target in moderations if target == c]
        if sources:
            matrix = np.column_stack([frame[s] for s in sources])
            beta = np.linalg.lstsq(matrix, frame[c], rcond=None)[0]
            coefficients.update({(s, c): v for s, v in zip(sources, beta)})
            r2[c] = 1 - ((frame[c] - matrix @ beta) ** 2).sum() / (n - 1)
    return weights, loadings, frame, coefficients, r2


def routes(paths, start, end):
    """Every chain of two or more steps between two constructs."""
    found = []

    def walk(chain):
        for a, b in paths:
            if a == chain[-1]:
                if b == end and len(chain) > 1:
                    found.append([*chain, b])
                elif b != end:
                    walk([*chain, b])

    walk([start])
    return found


def effects(coefficients, chains):
    out = {'path': dict(coefficients)}
    out['indirect'] = {
        chain: float(np.prod([coefficients[a, b] for a, b in zip(chain, chain[1:])])) for chain in chains
    }
    return out


def htmt(r, places, names):
    found = {}
    for i, a in enumerate(names):
        for b in names[:i]:
            cross = np.abs(r[np.ix_(places[a], places[b])]).mean()
            within = []
            for c in (a, b):
                block = np.abs(r[np.ix_(places[c], places[c])])
                size = len(block)
                within.append(1.0 if size == 1 else (block.sum() - size) / (size * (size - 1)))
            found[b, a] = cross / np.sqrt(within[0] * within[1])
    return found


def vifs(matrix):
    """Variance inflation from a correlation matrix."""
    return np.diag(np.linalg.pinv(matrix))


def standard(x):
    spread = x.std(axis=0, ddof=1)
    return None if np.any(spread < 1e-10) else (x - x.mean(axis=0)) / spread


def pls(df, params, rounds=ROUNDS, seed=123):
    blocks, order, paths, moderations = model_of(params)
    blocks = {c: blocks[c] for c in order}
    columns = [i for listed, _mode in blocks.values() for i in listed]
    checks = []
    data = items(df, columns, 2, checks, 20)
    x = standard(data.to_numpy())
    n = len(x)
    places = {c: [columns.index(i) for i in blocks[c][0]] for c in blocks}
    found = estimate(x, blocks, places, paths, moderations)
    if found is None:
        raise LabError(_('PLS алгоритмі жинақталмады. Модель мен деректі тексеріңіз.', 'Алгоритм PLS не сошёлся. Проверьте модель и данные.'))
    weights, loadings, frame, coefficients, r2 = found
    r = np.corrcoef(x.T)
    names = list(blocks)
    reflective = [c for c in names if blocks[c][1] == 'A']
    chains = [tuple(c) for a in names for b in names for c in routes(paths, a, b)]
    links = list(coefficients)
    discriminant = htmt(r, places, reflective) if len(reflective) > 1 else {}
    boot = bootstrap(data.to_numpy(), blocks, places, paths, moderations, chains, reflective, loadings, rounds, seed)
    good, tried = len(boot['path']), boot['tried']
    if good < 0.5 * tried or good < 200:
        raise LabError(
            _('Бутстрэп тұрақсыз: іріктеме бұл модельге тым аз.', 'Бутстрэп неустойчив: выборка слишком мала для этой модели.')
        )
    arrows = max(sum(b == c for _a, b in links) for c in names)
    checks += [
        small_sample(n, max(100, 10 * arrows)),
        check('Bootstrap', 'ok' if good >= 0.95 * rounds else 'warn', _(f'{good} / {rounds} іріктеме есептелді.', f'Посчитано выборок: {good} из {rounds}.')),
    ]

    reliability, problems = [], []
    for c in names:
        size, weight, loading = len(places[c]), weights[c], loadings[c]
        if blocks[c][1] == 'B':
            reliability.append([c, size, _('формативті', 'формативный'), '—', '—', '—', '—'])
            continue
        if size == 1:
            reliability.append([c, 1, _('бір айнымалы', 'одна переменная'), '—', '—', '—', '—'])
            continue
        block = r[np.ix_(places[c], places[c])]
        alpha = size / (size - 1) * (1 - size / block.sum())
        composite = loading.sum() ** 2 / (loading.sum() ** 2 + (1 - loading**2).sum())
        ave = (loading**2).mean()
        off = block - np.diag(np.diag(block))
        ww = np.outer(weight, weight)
        rho = (weight @ weight) ** 2 * (weight @ off @ weight) / (weight @ (ww - np.diag(np.diag(ww))) @ weight)
        reliability.append([c, size, _('рефлективті', 'рефлективный'), unit(alpha, 3), unit(rho, 3), unit(composite, 3), unit(ave, 3)])
        if composite < 0.7:
            problems.append(_(f'{c}: CR = {unit(composite)} < 0,70', f'{c}: CR = {unit(composite)} < 0,70'))
        if ave < 0.5:
            problems.append(_(f'{c}: AVE = {unit(ave)} < 0,50', f'{c}: AVE = {unit(ave)} < 0,50'))
    outer = []
    for c in names:
        for i, item in enumerate(blocks[c][0]):
            block = r[np.ix_(places[c], places[c])]
            samples = boot['loading'][:, places[c][i]]
            outer.append([c, item, unit(loadings[c][i], 3), num(weights[c][i], 3), ci(*np.percentile(samples, [2.5, 97.5]), 3), num(vifs(block)[i])])
            if blocks[c][1] == 'A' and len(places[c]) > 1 and loadings[c][i] < 0.4:
                problems.append(_(f'{item}: жүктемесі {unit(loadings[c][i])} < 0,40', f'{item}: нагрузка {unit(loadings[c][i])} < 0,40'))
    tables = [
        table(
            _('Өлшеу моделі: сенімділік және конвергентті валидтілік', 'Измерительная модель: надёжность и конвергентная валидность'),
            [_('Конструкт', 'Конструкт'), _('Саны', 'Вопросов'), _('Түрі', 'Тип'), 'α', 'rho_A', 'CR', 'AVE'],
            reliability,
            _('Шектер: CR ≥ 0,70, AVE ≥ 0,50. α стандартталған.', 'Пороги: CR ≥ 0,70, AVE ≥ 0,50. α стандартизованная.'),
        ),
        table(
            _('Жүктемелер мен салмақтар', 'Нагрузки и веса'),
            [_('Конструкт', 'Конструкт'), _('Айнымалы', 'Переменная'), _('Жүктеме', 'Нагрузка'), _('Салмақ', 'Вес'), _('95% CI (жүктеме)', '95% CI (нагрузка)'), 'VIF'],
            outer,
            _('Жүктеме ≥ 0,708 болғаны жөн.', 'Желательна нагрузка ≥ 0,708.'),
        ),
    ]
    if discriminant:
        corner = ['', *reflective[:-1]]
        rows = []
        for i, a in enumerate(reflective[1:], 1):
            rows.append([a, *(unit(discriminant[b, a], 3) for b in reflective[:i]), *[''] * (len(reflective) - 1 - i)])
        tables.append(table('HTMT', corner, rows, _('Шегі 0,85 (ұқсас ұғымдарға 0,90).', 'Порог 0,85 (для близких понятий 0,90).')))
        limits = []
        for pair, value in discriminant.items():
            high = np.percentile(boot['htmt'][pair], 95)
            limits.append([f'{pair[0]} ↔ {pair[1]}', unit(value, 3), unit(high, 3)])
            if value >= 0.9:
                problems.append(f'HTMT {pair[0]} ↔ {pair[1]} = {unit(value)} ≥ 0,90')
        tables.append(table(_('HTMT: бір жақты 95% жоғарғы шегі', 'HTMT: односторонняя верхняя граница 95%'), [_('Жұп', 'Пара'), 'HTMT', '95%'], limits))
        rows = []
        for i, a in enumerate(reflective):
            cells = [unit(np.corrcoef(frame[a], frame[b])[0, 1], 3) for b in reflective[:i]]
            rows.append([a, *cells, f'{unit(np.sqrt((loadings[a] ** 2).mean()), 3)}', *[''] * (len(reflective) - 1 - i)])
        tables.append(
            table(_('Форнелл–Ларкер', 'Форнелл–Ларкер'), ['', *reflective], rows, _('Диагональда √AVE, төменде конструкттардың корреляциясы.', 'На диагонали √AVE, ниже — корреляции конструктов.'))
        )
    structural, quality, summary, worst = [], [], [], 0.0
    for c in names:
        sources = [a for a, b in links if b == c]
        if not sources:
            continue
        matrix = np.column_stack([frame[s] for s in sources])
        inflation = vifs(np.corrcoef(matrix.T)) if len(sources) > 1 else [1.0]
        worst = max(worst, *inflation)
        adjusted = 1 - (1 - r2[c]) * (n - 1) / (n - len(sources) - 1)
        quality.append([c, unit(r2[c], 3), unit(adjusted, 3)])
        for i, s in enumerate(sources):
            rest = np.delete(matrix, i, axis=1)
            less = 1 - ((frame[c] - rest @ np.linalg.lstsq(rest, frame[c], rcond=None)[0]) ** 2).sum() / (n - 1) if rest.size else 0.0
            f2 = (r2[c] - less) / (1 - r2[c]) if r2[c] < 1 else np.inf
            line = inference(coefficients[s, c], boot['path'][:, links.index((s, c))])
            structural.append([f'{s} → {c}', unit(coefficients[s, c], 3), *line['cells'], num(f2, 3), num(inflation[i])])
            summary.append(
                _(f'{s} → {c}: маңызды, {line["text"]}.', f'{s} → {c}: значимо, {line["text"]}.')
                if line['p'] < 0.05
                else _(f'{s} → {c}: маңызды әсер табылмады, {line["text"]}.', f'{s} → {c}: значимый эффект не найден, {line["text"]}.')
            )
    head = ['SE', 't', 'p', '95% CI']
    tables += [
        table(_('Құрылымдық модель', 'Структурная модель'), [_('Жол', 'Путь'), 'β', *head, 'f²', 'VIF'], structural, _(f'Бутстрэп: {good} іріктеме, перцентильді аралық, екі жақты p.', f'Бутстрэп: {good} выборок, перцентильный интервал, двусторонний p.')),
        table('R²', [_('Конструкт', 'Конструкт'), 'R²', _('Түзетілген R²', 'Скорр. R²')], quality),
    ]
    if chains:
        rows = []
        for i, chain in enumerate(chains):
            value = float(np.prod([coefficients[a, b] for a, b in zip(chain, chain[1:])]))
            line = inference(value, boot['indirect'][:, i])
            direct = (chain[0], chain[-1])
            kind = mediation(value, line['p'], coefficients.get(direct), boot['path'][:, links.index(direct)] if direct in links else None)
            rows.append([' → '.join(chain), unit(value, 3), *line['cells'], kind])
            summary.append(f'{" → ".join(chain)}: {kind}, {line["text"]}.')
        tables.append(table(_('Медиация: жанама әсерлер', 'Медиация: косвенные эффекты'), [_('Тізбек', 'Цепочка'), 'β', *head, _('Түрі', 'Тип')], rows))
    charts = [drawing(blocks, paths, coefficients, r2, moderations)]
    charts += [slopes(m, coefficients) for m in moderations]
    checks.append(
        check(
            _('Құрылымдық модельдегі VIF', 'VIF в структурной модели'),
            'ok' if worst < 3.3 else 'warn' if worst < 5 else 'fail',
            _(f'Ең үлкені {num(worst)}; 3,3-тен аз болғаны жөн.', f'Наибольший {num(worst)}; желательно меньше 3,3.'),
        )
    )
    checks.append(
        check(
            _('Өлшеу моделі', 'Измерительная модель'),
            'warn' if problems else 'ok',
            '; '.join(problems[:12]) + '.' if problems else _('Сенімділік пен валидтілік шектері орындалды.', 'Пороги надёжности и валидности выполнены.'),
        )
    )
    recommendations = []
    if problems:
        recommendations.append(
            _('Алдымен өлшеу моделін түзетіңіз: ол сенімді болмайынша жол коэффициенттерін түсіндіруге болмайды.', 'Сначала исправьте измерительную модель: без этого толковать коэффициенты путей нельзя.')
        )
    recommendations += [
        _(
            'Мақалада «PLS-SEM, Researchers.kz Data Analysis Lab» деп көрсетіңіз: есеп SmartPLS бағдарламасында жасалған жоқ.',
            'В статье указывайте «PLS-SEM, Researchers.kz Data Analysis Lab»: расчёт выполнен не в программе SmartPLS.',
        ),
        _(*NOT_CAUSAL),
    ]
    name = 'PLS-SEM'
    return {
        'title': name,
        'method': method(
            _('PLS-SEM, жол салмақтау схемасы, бутстрэп', 'PLS-SEM, схема взвешивания путей, бутстрэп'),
            _(
                'Жасырын ұғымдар арасындағы байланыс жүйесі бірге бағаланады. Өз алгоритміміз Lohmöller әдісімен есептейді, SmartPLS емес.',
                'Система связей между скрытыми понятиями оценивается целиком. Считает собственная реализация алгоритма Ломёллера, а не SmartPLS.',
            ),
        ),
        'n': n,
        'checks': [c for c in checks if c],
        'tables': tables,
        'charts': charts,
        'summary': summary,
        'recommendations': recommendations,
        'code': {'python': '', 'r': seminr(blocks, paths, moderations, columns), 'spss': ''},
    }


def bootstrap(raw, blocks, places, paths, moderations, chains, reflective, loadings, rounds, seed):
    random = np.random.default_rng(seed)
    path, indirect, loading, ratios = [], [], [], {}
    n, names, tried, end = len(raw), list(blocks), 0, time.monotonic() + SECONDS
    for _round in range(rounds):
        if time.monotonic() > end:
            break
        tried += 1
        x = standard(raw[random.integers(0, n, n)])
        found = estimate(x, blocks, places, paths, moderations) if x is not None else None
        if found is None:
            continue
        _weights, sample, _frame, coefficients, _r2 = found
        # A construct's sign is arbitrary: keep it as in the full sample.
        sign = {c: -1 if sample[c] @ loadings[c] < 0 else 1 for c in names}
        sign.update({f'{a} × {b}': sign[a] * sign[b] for a, b, _t in moderations})
        coefficients = {(a, b): v * sign[a] * sign[b] for (a, b), v in coefficients.items()}
        path.append(list(coefficients.values()))
        indirect.append([np.prod([coefficients[a, b] for a, b in zip(c, c[1:])]) for c in chains])
        loading.append(np.concatenate([sample[c] * sign[c] for c in names]))
        if len(reflective) > 1:
            for pair, value in htmt(x.T @ x / (n - 1), places, reflective).items():
                ratios.setdefault(pair, []).append(value)
    return {'path': np.array(path), 'indirect': np.array(indirect), 'loading': np.array(loading), 'htmt': ratios, 'tried': tried}


def inference(value, samples):
    error = samples.std(ddof=1)
    t = value / error if error > 0 else np.nan
    p = 2 * stats.norm.sf(abs(t))
    limits = ci(*np.percentile(samples, [2.5, 97.5]), 3, unit)
    return {
        'p': p,
        'cells': [num(error, 3), num(t), p_cell(p), limits],
        'text': f'β = {unit(value, 3)}, t = {num(t)}, {p_text(p)}, 95% CI {limits}',
    }


def mediation(indirect, p, direct, samples):
    """Zhao, Lynch & Chen (2010)."""
    if p >= 0.05:
        return _('медиация табылмады', 'медиация не найдена')
    if direct is None or 2 * stats.norm.sf(abs(direct / samples.std(ddof=1))) >= 0.05:
        return _('толық медиация', 'полная медиация')
    if direct * indirect > 0:
        return _('ішінара медиация (толықтырушы)', 'частичная медиация (дополняющая)')
    return _('ішінара медиация (қарсы бағытты)', 'частичная медиация (конкурирующая)')


def drawing(blocks, paths, coefficients, r2, moderations):
    level = {}
    for c in blocks:
        level[c] = max([level[a] + 1 for a, b in paths if b == c], default=0)
    spots = {}
    for step in range(max(level.values()) + 1):
        column = [c for c in blocks if level[c] == step]
        for i, c in enumerate(column):
            # Every other column sits half a step higher, so that a path over a construct is not hidden by it.
            spots[c] = (step * 3.2 + 0.25 * (i % 2), (len(column) - 1) / 2 - i + 0.5 * (step % 2))
    tall = max(sum(level[c] == s for c in blocks) for s in level.values())
    figure, axis = plt.subplots(figsize=(2.6 * (max(level.values()) + 1) + 1, 1.3 * tall + 1.6))
    for a, b in paths:
        axis.annotate('', spots[b], spots[a], arrowprops={'arrowstyle': '->', 'color': GREY, 'shrinkA': 34, 'shrinkB': 34})
        # A path over another column carries its label in the gap before that column.
        near = 0.55 if level[b] - level[a] < 2 else 1 - 0.45 / (level[b] - level[a])
        x, y = (near * spots[a][i] + (1 - near) * spots[b][i] for i in (0, 1))
        axis.text(x, y, unit(coefficients[a, b]), ha='center', va='center', fontsize=9, bbox={'fc': 'white', 'ec': 'none', 'pad': 1.5})
    for c, (x, y) in spots.items():
        label = c[:20] + (f'\nR² = {unit(r2[c])}' if c in r2 else '')
        axis.text(x, y, label, ha='center', va='center', color='white', fontsize=9, bbox={'boxstyle': 'round,pad=0.6', 'fc': BLUE, 'ec': 'none'})
    for i, (a, b, target) in enumerate(moderations):
        axis.text(0.01, 0.01 + 0.07 * i, f'{a} × {b} → {target}: {unit(coefficients[f"{a} × {b}", target])}', transform=axis.transAxes, fontsize=8)
    xs, ys = zip(*spots.values())
    axis.set(xlim=(min(xs) - 1.1, max(xs) + 1.1), ylim=(min(ys) - 0.8, max(ys) + 0.8))
    axis.axis('off')
    return chart(_('Жол моделі', 'Модель путей'), figure)


def slopes(moderation, coefficients):
    a, b, target = moderation
    main, other, joint = coefficients[a, target], coefficients[b, target], coefficients[f'{a} × {b}', target]
    figure, axis = plt.subplots(figsize=(4.4, 3.2))
    line = np.array([-1.0, 1.0])
    for level, style in ((-1, '--'), (0, '-'), (1, ':')):
        axis.plot(line, main * line + other * level + joint * level * line, ls=style, label=f'{b[:18]}: {level:+d} SD' if level else f'{b[:18]}: M')
    axis.set(xlabel=f'{a[:30]} (SD)', ylabel=target[:30])
    axis.legend(fontsize=8)
    return chart(_(f'Модерация: {a} × {b}', f'Модерация: {a} × {b}'), figure)


def seminr(blocks, paths, moderations, columns):
    lines = []
    for c, (listed, mode) in blocks.items():
        weights = '' if mode == 'A' else ', weights = mode_B'
        lines.append(f'  composite("{c}", c({qs(listed)}){weights})')
    lines += [f'  interaction_term(iv = "{a}", moderator = "{b}", method = two_stage)' for a, b, _t in moderations]
    structure = [f'  paths(from = "{a}", to = "{b}")' for a, b in paths]
    structure += [f'  paths(from = "{a}*{b}", to = "{t}")' for a, b, t in moderations]
    return (
        'library(seminr)\nmm <- constructs(\n' + ',\n'.join(lines) + '\n)\nsm <- relationships(\n' + ',\n'.join(structure)
        + f'\n)\nm <- estimate_pls(na.omit(df[c({qs(columns)})]), mm, sm)\nsummary(m)\nsummary(bootstrap_model(m, nboot = 5000))'
    )
