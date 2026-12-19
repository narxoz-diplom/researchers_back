"""Regression, panel data and the basics of machine learning."""

import numpy as np
import pandas as pd
import statsmodels.api as sm
from pandas.api.types import is_numeric_dtype
from scipy import stats
from statsmodels.stats.diagnostic import het_breuschpagan
from statsmodels.stats.outliers_influence import variance_inflation_factor
from statsmodels.stats.stattools import durbin_watson

from basic import key
from common import (
    BLUE,
    GREY,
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
    p_cell,
    p_text,
    plt,
    q,
    qs,
    small_sample,
    spss,
    table,
    unit,
)


def design(df, predictors):
    """Predictors as numbers; a category becomes 0/1 columns against its first level."""
    need(df, predictors)
    if not predictors:
        raise LabError(_('Кемінде бір тәуелсіз айнымалы таңдаңыз.', 'Выберите хотя бы один предиктор.'))
    parts, notes = [], []
    for name in predictors:
        if is_numeric_dtype(df[name]) and not pd.api.types.is_bool_dtype(df[name]):
            parts.append(df[[name]].astype(float))
            continue
        values = df[name].map(key, na_action='ignore')
        levels = sorted(values.dropna().unique())
        if not 2 <= len(levels) <= 12:
            raise LabError(
                _(
                    f'«{name}» санаттық айнымалысында {len(levels)} деңгей бар, 2–12 болуы керек.',
                    f'В категориальной переменной «{name}» уровней: {len(levels)}, нужно от 2 до 12.',
                )
            )
        dummies = pd.DataFrame({f'{name}: {level}': (values == level).astype(float) for level in levels[1:]})
        dummies[values.isna()] = np.nan
        parts.append(dummies)
        notes.append(f'{name} = {levels[0]}')
    return pd.concat(parts, axis=1), notes


def prepared(df, outcome, predictors, checks):
    if outcome in predictors:
        raise LabError(
            _('Тәуелді айнымалы тәуелсіздердің ішінде тұр.', 'Зависимая переменная указана и среди предикторов.')
        )
    x, notes = design(df, predictors)
    data = complete(x.assign(**{'_y': df[outcome]}), x.shape[1] + 3, checks)
    x, y = data.drop(columns='_y'), data['_y']
    flat = [c for c in x.columns if x[c].nunique() < 2]
    if flat:
        raise LabError(_(f'«{flat[0]}» мүлде өзгермейді.', f'«{flat[0]}» совсем не меняется.'))
    matrix = sm.add_constant(x)
    if np.linalg.matrix_rank(matrix.to_numpy()) < matrix.shape[1]:
        raise LabError(
            _(
                'Тәуелсіз айнымалылар бірін-бірі толық қайталайды. Біреуін алып тастаңыз.',
                'Предикторы полностью повторяют друг друга. Уберите один из них.',
            )
        )
    return matrix, y, notes


def reference(notes):
    return _('Салыстыру деңгейі: ', 'Базовый уровень: ') + '; '.join(notes) + '.' if notes else ''


def vif_check(matrix):
    if matrix.shape[1] < 3:
        return {}, None
    values = {c: variance_inflation_factor(matrix.to_numpy(), i) for i, c in enumerate(matrix.columns) if i}
    worst = max(values, key=values.get)
    return values, check(
        _('Мультиколлинеарлық', 'Мультиколлинеарность'),
        'ok' if values[worst] < 5 else 'warn' if values[worst] < 10 else 'fail',
        _(
            f'Ең үлкен VIF = {num(values[worst])} ({worst}); 5-тен аз болғаны жөн.',
            f'Наибольший VIF = {num(values[worst])} ({worst}); желательно меньше 5.',
        ),
    )


def linear(df, outcome, predictors):
    checks = []
    frame = df.assign(**{outcome: numeric(df, [outcome])[outcome]})
    matrix, y, notes = prepared(frame, outcome, predictors, checks)
    if y.nunique() < 3:
        raise LabError(
            _(
                'Тәуелді айнымалы екі ғана мән алады: логистикалық регрессияны таңдаңыз.',
                'Зависимая переменная принимает только два значения: выберите логистическую регрессию.',
            )
        )
    model = sm.OLS(y, matrix).fit()
    _lm, bp, *_rest = het_breuschpagan(model.resid, matrix)
    robust = bp < 0.05
    shown = model.get_robustcov_results('HC3') if robust else model
    b, se, t, p = (np.asarray(x) for x in (shown.params, shown.bse, shown.tvalues, shown.pvalues))
    limits = np.asarray(shown.conf_int())
    n, k, rest = len(y), matrix.shape[1] - 1, int(model.df_resid)
    vif, vif_note = vif_check(matrix)
    fits, found = normality(model.resid)
    checks += [
        check(_('Қалдықтардың қалыпты таралуы', 'Нормальность остатков'), 'ok' if fits else 'warn', found),
        check(
            _('Гомоскедастикалық (Бройш–Паган)', 'Гомоскедастичность (Бройш–Паган)'),
            'warn' if robust else 'ok',
            p_text(bp)
            + (
                _('. Стандартты қателер HC3 әдісімен түзетілді.', '. Стандартные ошибки исправлены методом HC3.')
                if robust
                else ''
            ),
        ),
    ]
    dw = durbin_watson(model.resid)
    checks.append(
        check(
            _('Қалдықтардың тәуелсіздігі (Дарбин–Уотсон)', 'Независимость остатков (Дарбин–Уотсон)'),
            'ok' if 1.5 <= dw <= 2.5 else 'warn',
            _(f'DW = {num(dw)}; жолдар реті маңызды болса ғана мәні бар.', f'DW = {num(dw)}; важно, только если порядок строк имеет смысл.'),
        )
    )
    cook = model.get_influence().cooks_distance[0]
    strong = int((cook > 1).sum())
    checks.append(
        check(
            _('Ықпалды бақылаулар (Кук)', 'Влиятельные наблюдения (Кук)'),
            'warn' if strong else 'ok',
            _(f'D > 1: {strong}, ең үлкені {num(cook.max())}.', f'D > 1: {strong}, наибольшее {num(cook.max())}.'),
        )
    )
    checks += [vif_note, small_sample(n, max(30, 10 * k))]
    beta = model.params * matrix.std() / y.std()
    f, f_p = float(np.squeeze(shown.fvalue)), float(np.squeeze(shown.f_pvalue))
    f2 = model.rsquared / (1 - model.rsquared) if model.rsquared < 1 else np.inf
    rows = []
    for i, c in enumerate(matrix.columns):
        head = [_('Тұрақты', 'Константа'), num(b[i], 3), num(se[i], 3), ''] if i == 0 else [c, num(b[i], 3), num(se[i], 3), num(beta[c], 2)]
        rows.append([*head, num(t[i]), p_cell(p[i]), ci(*limits[i], 3), num(vif[c]) if c in vif else ''])
    fit = f'F({k}, {rest}) = {num(f)}, {p_text(f_p)}, R² = {unit(model.rsquared)}, {_("түзетілген", "скорр.")} R² = {unit(model.rsquared_adj)}'
    summary = [
        _(f'Модель маңызды: {fit}.', f'Модель значима: {fit}.')
        if f_p < 0.05
        else _(f'Модель тұтас маңызды емес: {fit}.', f'Модель в целом не значима: {fit}.')
    ]
    for i, c in enumerate(matrix.columns):
        if i and p[i] < 0.05 and len(summary) < 10:
            stat = f'b = {num(b[i], 3)}, β = {num(beta[c])}, t({rest}) = {num(t[i])}, {p_text(p[i])}, 95% CI {ci(*limits[i], 3)}'
            summary.append(f'{c}: {stat}.')
    weak = [c for i, c in enumerate(matrix.columns) if i and p[i] >= 0.05]
    if weak:
        listed = ', '.join(weak[:10])
        summary.append(_(f'Маңызды байланысы табылмағандар: {listed}.', f'Значимая связь не найдена: {listed}.'))
    figure, (left, right) = plt.subplots(1, 2, figsize=(8, 3.3))
    left.scatter(model.fittedvalues, model.resid, s=12, alpha=0.5)
    left.axhline(0, color=GREY, lw=1)
    left.set(xlabel=_('Болжанған мән', 'Предсказанное значение'), ylabel=_('Қалдық', 'Остаток'))
    (x_line, y_line), (slope, start, _r) = stats.probplot(model.resid)
    right.scatter(x_line, y_line, s=12, alpha=0.5)
    right.plot(x_line, slope * x_line + start, color=GREY, lw=1)
    right.set(xlabel=_('Теориялық квантиль', 'Теоретический квантиль'), ylabel=_('Қалдық', 'Остаток'))
    figure.tight_layout()
    name = _('Сызықтық регрессия (ЕКӘ)', 'Линейная регрессия (МНК)')
    terms = ' + '.join(f'`{c}`' for c in predictors)
    fitting = '.fit(cov_type="HC3")' if robust else '.fit()'
    return {
        'title': name,
        'method': method(
            name,
            _(
                'Сандық көрсеткіштің бірнеше айнымалымен байланысы бір модельде бағаланады.',
                'Связь числового показателя с несколькими переменными оценивается в одной модели.',
            ),
        ),
        'n': n,
        'checks': [c for c in checks if c],
        'tables': [
            table(
                _(f'Коэффициенттер. Тәуелді айнымалы: {outcome}', f'Коэффициенты. Зависимая переменная: {outcome}'),
                [_('Айнымалы', 'Переменная'), 'b', 'SE', 'β', 't', 'p', '95% CI', 'VIF'],
                rows,
                ' '.join(x for x in (reference(notes), 'SE: HC3.' if robust else '') if x),
            ),
            table(
                _('Модельдің сапасы', 'Качество модели'),
                ['R²', _('Түзетілген R²', 'Скорр. R²'), 'F', 'p', 'f²', 'AIC', 'BIC', 'n'],
                [[unit(model.rsquared, 3), unit(model.rsquared_adj, 3), num(f), p_cell(f_p), num(f2), num(model.aic, 1), num(model.bic, 1), n]],
            ),
        ],
        'charts': [chart(_('Қалдықтарды тексеру', 'Проверка остатков'), figure)],
        'summary': summary,
        'recommendations': [_(*NOT_CAUSAL)],
        'code': {
            'python': 'import statsmodels.api as sm\n'
            f'd = df[[{qs([outcome, *predictors])}]].dropna()\n'
            f'X = sm.add_constant(pd.get_dummies(d[[{qs(predictors)}]], drop_first=True, dtype=float))\n'
            f'print(sm.OLS(d[{q(outcome)}], X){fitting}.summary())',
            'r': f'm <- lm(`{outcome}` ~ {terms}, data = df)\nsummary(m); confint(m)',
            'spss': f'REGRESSION\n  /STATISTICS COEFF CI(95) R ANOVA COLLIN TOL\n  /DEPENDENT {spss(outcome)}\n'
            f'  /METHOD=ENTER {" ".join(map(spss, predictors))}\n  /RESIDUALS DURBIN NORMPROB(ZRESID).',
        },
    }


def logistic(df, outcome, predictors):
    from sklearn.metrics import roc_auc_score, roc_curve

    need(df, [outcome])
    checks = []
    levels = sorted(df[outcome].dropna().unique(), key=lambda v: (isinstance(v, str), v))
    if len(levels) != 2:
        raise LabError(
            _(
                f'«{outcome}» дәл екі мән алуы керек, қазір — {len(levels)}.',
                f'«{outcome}» должна принимать ровно два значения, сейчас — {len(levels)}.',
            )
        )
    event = key(levels[1])
    frame = df.assign(**{outcome: df[outcome].map({levels[0]: 0.0, levels[1]: 1.0}).astype(float)})
    matrix, y, notes = prepared(frame, outcome, predictors, checks)
    if y.nunique() < 2:
        raise LabError(_('Толық жолдарда тек бір нәтиже қалды.', 'В заполненных строках остался только один исход.'))
    try:
        model = sm.Logit(y, matrix).fit(disp=0, maxiter=200)
        good = model.mle_retvals['converged'] and np.abs(model.bse).max() < 1e3 and np.isfinite(model.bse).all()
    except Exception:
        good = False
    if not good:
        raise LabError(
            _(
                'Модель жинақталмады: айнымалылардың бірі нәтижені толық ажыратады немесе дерек аз.',
                'Модель не сошлась: одна из переменных полностью разделяет исходы или данных мало.',
            )
        )
    n, k, events = len(y), matrix.shape[1] - 1, int(min(y.sum(), len(y) - y.sum()))
    per = events / k
    checks.append(
        check(
            _('Бір айнымалыға келетін оқиғалар (EPV)', 'Событий на переменную (EPV)'),
            'ok' if per >= 10 else 'warn',
            _(f'{num(per, 1)}; 10-нан кем болмағаны жөн.', f'{num(per, 1)}; желательно не меньше 10.'),
        )
    )
    vif, vif_note = vif_check(matrix)
    checks.append(vif_note)
    chance = model.predict(matrix)
    groups = pd.qcut(chance, 10, duplicates='drop')
    parts = pd.DataFrame({'y': y, 'p': chance}).groupby(groups, observed=True).agg(['sum', 'count'])
    if len(parts) > 2:
        seen, expected, size = parts['y', 'sum'], parts['p', 'sum'], parts['y', 'count']
        hl = float(((seen - expected) ** 2 / (expected * (1 - expected / size))).sum())
        hl_p = stats.chi2.sf(hl, len(parts) - 2)
        checks.append(
            check(
                _('Модельдің сәйкестігі (Хосмер–Лемешоу)', 'Согласие модели (Хосмер–Лемешоу)'),
                'ok' if hl_p >= 0.05 else 'warn',
                f'χ²({len(parts) - 2}) = {num(hl)}, {p_text(hl_p)}',
            )
        )
    limits = model.conf_int().to_numpy()
    rows, summary = [], []
    nagelkerke = (1 - np.exp(2 / n * (model.llnull - model.llf))) / (1 - np.exp(2 / n * model.llnull))
    fit = f'χ²({k}) = {num(model.llr)}, {p_text(model.llr_pvalue)}, Nagelkerke R² = {unit(nagelkerke)}'
    summary.append(
        _(f'Модель маңызды: {fit}.', f'Модель значима: {fit}.')
        if model.llr_pvalue < 0.05
        else _(f'Модель тұтас маңызды емес: {fit}.', f'Модель в целом не значима: {fit}.')
    )
    for i, c in enumerate(matrix.columns):
        b, p = model.params.iloc[i], model.pvalues.iloc[i]
        odds, limit = np.exp(b), ci(*np.exp(limits[i]))
        name = c if i else _('Тұрақты', 'Константа')
        rows.append([name, num(b, 3), num(model.bse.iloc[i], 3), num((b / model.bse.iloc[i]) ** 2), p_cell(p), num(odds), limit])
        if i and p < 0.05 and len(summary) < 10:
            summary.append(f'{c}: OR = {num(odds)}, 95% CI {limit}, {p_text(p)}.')
    auc = roc_auc_score(y, chance)
    guess = chance >= 0.5
    hit = float((guess == (y == 1)).mean())
    sensitivity, specificity = float(guess[y == 1].mean()), float((~guess[y == 0]).mean())
    false, true, _cuts = roc_curve(y, chance)
    figure, axis = plt.subplots(figsize=(3.8, 3.5))
    axis.plot(false, true, color=BLUE)
    axis.plot([0, 1], [0, 1], color=GREY, lw=1, ls='--')
    axis.set(xlabel=_('1 − ерекшелік', '1 − специфичность'), ylabel=_('Сезімталдық', 'Чувствительность'))
    name = _('Логистикалық регрессия', 'Логистическая регрессия')
    terms = ' + '.join(f'`{c}`' for c in predictors)
    return {
        'title': name,
        'method': method(
            name,
            _(
                f'Тәуелді айнымалы екі мән алады. «{event}» нәтижесінің ықтималдығы модельденеді.',
                f'Зависимая переменная принимает два значения. Моделируется вероятность исхода «{event}».',
            ),
        ),
        'n': n,
        'checks': [c for c in checks if c],
        'tables': [
            table(
                _(f'Коэффициенттер. Нәтиже: {outcome} = {event}', f'Коэффициенты. Исход: {outcome} = {event}'),
                [_('Айнымалы', 'Переменная'), 'b', 'SE', 'Wald', 'p', 'OR', '95% CI (OR)'],
                rows,
                reference(notes),
            ),
            table(
                _('Модельдің сапасы', 'Качество модели'),
                ['Nagelkerke R²', 'McFadden R²', 'AUC', _('Дәлдік', 'Точность'), _('Сезімталдық', 'Чувствительность'), _('Ерекшелік', 'Специфичность'), 'n'],
                [[unit(nagelkerke, 3), unit(model.prsquared, 3), unit(auc, 3), f'{hit:.1%}', f'{sensitivity:.1%}', f'{specificity:.1%}', n]],
                _('Болжау шегі 0,5. Сол деректің өзінде есептелді, жаңа деректе төменірек болады.', 'Порог 0,5. Посчитано на тех же данных, на новых будет ниже.'),
            ),
        ],
        'charts': [chart(_('ROC қисығы', 'ROC-кривая'), figure)],
        'summary': summary,
        'recommendations': [_(*NOT_CAUSAL)],
        'code': {
            'python': 'import statsmodels.api as sm\n'
            f'd = df[[{qs([outcome, *predictors])}]].dropna()\n'
            f'y = (d[{q(outcome)}].astype(str) == {q(event)}).astype(int)\n'
            f'X = sm.add_constant(pd.get_dummies(d[[{qs(predictors)}]], drop_first=True, dtype=float))\n'
            'print(sm.Logit(y, X).fit().summary())',
            'r': f'm <- glm(I(`{outcome}` == {q(event)}) ~ {terms}, data = df, family = binomial)\n'
            'summary(m); exp(cbind(OR = coef(m), confint(m)))',
            'spss': f'LOGISTIC REGRESSION VARIABLES {spss(outcome)}\n  /METHOD=ENTER {" ".join(map(spss, predictors))}\n'
            '  /PRINT=GOODFIT CI(95).',
        },
    }


# ---------------------------------------------------------------- panel data


def panel(df, outcome, predictors, entity, time):
    """Pooled, fixed and random effects with the F, Breusch–Pagan and Hausman tests between them."""
    columns = [outcome, *predictors]
    if not predictors or len({*columns, entity, time}) != len(columns) + 2:
        raise LabError(
            _(
                'Тәуелді, тәуелсіз айнымалылар, объект пен уақыт — бәрі бөлек болуы керек.',
                'Зависимая переменная, предикторы, объект и время должны быть разными столбцами.',
            )
        )
    need(df, [entity, time])
    checks = []
    data = complete(numeric(df, columns).assign(_e=df[entity], _t=df[time]), len(predictors) + 10, checks)
    if data.duplicated(['_e', '_t']).any():
        raise LabError(
            _('Бір объектінің бір кезеңі екі рет кездеседі.', 'Один и тот же период объекта встречается дважды.')
        )
    size = data.groupby('_e')['_t'].transform('size')
    data = data[size > 1]
    objects, n, k = data['_e'].nunique(), len(data), len(predictors)
    if objects < 3 or n - objects - k < 3:
        raise LabError(
            _('Кемінде 2 кезеңі бар 3 объект керек.', 'Нужно не меньше 3 объектов, у каждого от 2 периодов.')
        )
    y, x, labels = data[outcome], data[predictors], data['_e']
    within_y, within_x = y - y.groupby(labels).transform('mean'), x - x.groupby(labels).transform('mean')
    flat = [c for c in predictors if within_x[c].abs().max() < 1e-10]
    if flat:
        raise LabError(
            _(
                f'«{flat[0]}» уақыт бойынша өзгермейді, бекітілген әсерлер моделі оны бағалай алмайды.',
                f'«{flat[0]}» не меняется во времени, модель с фиксированными эффектами её не оценит.',
            )
        )
    if np.linalg.matrix_rank(within_x.to_numpy()) < k:
        raise LabError(_('Тәуелсіз айнымалылар бірін-бірі қайталайды.', 'Предикторы повторяют друг друга.'))
    rest = n - objects - k
    codes = pd.factorize(labels)[0]
    pooled = sm.OLS(y, sm.add_constant(x)).fit()
    raw = sm.OLS(within_y, within_x).fit()
    s2 = raw.ssr / rest
    cov_fixed = pd.DataFrame(s2 * np.linalg.inv(within_x.T @ within_x), index=predictors, columns=predictors)
    # Standard errors clustered by object (Arellano), with the usual small-sample correction.
    scores = np.zeros((objects, k))
    np.add.at(scores, codes, within_x.to_numpy() * raw.resid.to_numpy()[:, None])
    bread = np.linalg.inv((within_x.T @ within_x).to_numpy())
    cov_cluster = bread @ scores.T @ scores @ bread * objects / (objects - 1) * (n - 1) / (n - k)
    # Swamy–Arora random effects.
    means = pd.concat([y, x], axis=1).groupby(labels).mean()
    count = labels.value_counts().reindex(means.index)
    theta, hausman, random = None, None, None
    if objects > k + 1:
        between = sm.OLS(means[outcome], sm.add_constant(means[predictors])).fit()
        harmonic = objects / (1 / count).sum()
        s2_u = max(0.0, between.ssr / (objects - k - 1) - s2 / harmonic)
        theta = 1 - np.sqrt(s2 / (count * s2_u + s2))
        share = labels.map(theta)
        x_random = x.sub(means[predictors].loc[labels].to_numpy() * share.to_numpy()[:, None])
        x_random.insert(0, 'const', 1 - share)
        random = sm.OLS(y - labels.map(means[outcome]) * share, x_random).fit()
        gap = raw.params - random.params[predictors]
        # One error variance for both models, otherwise the difference may not be positive.
        spread = cov_fixed - s2 * random.normalized_cov_params.loc[predictors, predictors]
        if np.linalg.eigvalsh(spread).min() > 1e-12:
            h = float(gap @ np.linalg.solve(spread, gap))
            hausman = (h, stats.chi2.sf(h, k))
    f_fixed = ((pooled.ssr - raw.ssr) / (objects - 1)) / s2
    f_p = stats.f.sf(f_fixed, objects - 1, rest)
    totals = np.zeros(objects)
    np.add.at(totals, codes, pooled.resid.to_numpy())
    sizes = np.bincount(codes)
    ratio = (totals**2).sum() / (pooled.resid**2).sum() - 1
    lm = n**2 / 2 * ratio**2 / ((sizes**2).sum() - n)
    lm_p = stats.chi2.sf(lm, 1)
    if f_p >= 0.05 and lm_p >= 0.05:
        chosen, why = 'pooled', _('объектілер арасында елеулі айырма табылмады', 'заметных различий между объектами нет')
    elif hausman is None or hausman[1] < 0.05:
        chosen = 'fixed'
        why = (
            _('Хаусман тесті кездейсоқ әсерлерді қабылдамайды', 'тест Хаусмана отвергает случайные эффекты')
            if hausman
            else _('Хаусман тестін есептеу мүмкін болмады, сақ таңдау алынды', 'тест Хаусмана посчитать не удалось, взят осторожный вариант')
        )
    else:
        chosen, why = 'random', _('Хаусман тесті кездейсоқ әсерлерге қарсы емес', 'тест Хаусмана не против случайных эффектов')
    names = {
        'pooled': _('Біріктірілген ЕКӘ', 'Объединённая МНК'),
        'fixed': _('Бекітілген әсерлер', 'Фиксированные эффекты'),
        'random': _('Кездейсоқ әсерлер', 'Случайные эффекты'),
    }
    se, freedom = np.sqrt(np.diag(cov_cluster)), objects - 1
    rows, summary = [], [_(f'Таңдалған модель: {names[chosen]} — {why}.', f'Выбрана модель: {names[chosen]} — {why}.')]
    models = {'pooled': pooled, 'random': random}
    for i, c in enumerate(predictors):
        b = raw.params[c]
        p = 2 * stats.t.sf(abs(b / se[i]), freedom)
        half = stats.t.ppf(0.975, freedom) * se[i]
        rows.append([c, num(b, 3), num(se[i], 3), num(b / se[i]), p_cell(p), ci(b - half, b + half, 3)])
        if chosen == 'fixed':
            summary.append(f'{c}: b = {num(b, 3)}, t({freedom}) = {num(b / se[i])}, {p_text(p)}, 95% CI {ci(b - half, b + half, 3)}.')
        else:
            m = models[chosen]
            summary.append(f'{c}: b = {num(m.params[c], 3)}, {p_text(m.pvalues[c])}, 95% CI {ci(*m.conf_int().loc[c], 3)}.')
    compared = []
    for c in predictors:
        cells = [f'{num(pooled.params[c], 3)} ({num(pooled.bse[c], 3)})', f'{num(raw.params[c], 3)} ({num(np.sqrt(cov_fixed.loc[c, c]), 3)})']
        cells.append(f'{num(random.params[c], 3)} ({num(random.bse[c], 3)})' if random is not None else '—')
        compared.append([c, *cells])
    within_r2 = 1 - raw.ssr / (within_y**2).sum()
    tests = [
        [_('F: объект әсерлері', 'F: эффекты объектов'), f'F({objects - 1}, {rest}) = {num(f_fixed)}', p_cell(f_p)],
        [_('Бройш–Паган LM', 'Бройш–Паган LM'), f'χ²(1) = {num(lm)}', p_cell(lm_p)],
        [_('Хаусман', 'Хаусман'), f'χ²({k}) = {num(hausman[0])}' if hausman else '—', p_cell(hausman[1]) if hausman else '—'],
    ]
    checks.append(small_sample(objects, 20))
    name = _('Панельдік регрессия', 'Панельная регрессия')
    terms = ' + '.join(f'`{c}`' for c in predictors)
    kind = {'pooled': 'pooling', 'fixed': 'within', 'random': 'random'}[chosen]
    return {
        'title': name,
        'method': method(
            f'{name}: {names[chosen]}',
            _(
                'Бір объектілер бірнеше кезеңде бақыланған. Үш модель есептеліп, тесттер арқылы біреуі таңдалады.',
                'Одни и те же объекты наблюдались несколько периодов. Считаются три модели, тесты выбирают одну.',
            ),
        ),
        'n': n,
        'checks': [c for c in checks if c],
        'tables': [
            table(
                names['fixed'] + _(' (объект бойынша кластерленген SE)', ' (SE кластеризованы по объектам)'),
                [_('Айнымалы', 'Переменная'), 'b', 'SE', 't', 'p', '95% CI'],
                rows,
                _(f'Ішкі R² = {unit(within_r2, 3)}; объект: {objects}, бақылау: {n}.', f'Внутренний R² = {unit(within_r2, 3)}; объектов: {objects}, наблюдений: {n}.'),
            ),
            table(_('Модельдерді салыстыру: b (SE)', 'Сравнение моделей: b (SE)'), [_('Айнымалы', 'Переменная'), *names.values()], compared),
            table(_('Модель таңдау тесттері', 'Тесты для выбора модели'), [_('Тест', 'Тест'), _('Статистика', 'Статистика'), 'p'], tests),
        ],
        'charts': [],
        'summary': summary,
        'recommendations': [
            _(
                'Уақытқа ортақ өзгерістер (дағдарыс, инфляция) болса, кезең айнымалыларын қосып тексеріңіз.',
                'Если были общие для всех изменения во времени (кризис, инфляция), проверьте модель с периодами.',
            ),
            _(*NOT_CAUSAL),
        ],
        'code': {
            'python': '# pip install linearmodels\nfrom linearmodels.panel import PanelOLS\n'
            f'd = df.set_index([{q(entity)}, {q(time)}])\n'
            f'PanelOLS(d[{q(outcome)}], d[[{qs(predictors)}]], entity_effects=True).fit(cov_type="clustered", cluster_entity=True)',
            'r': f'library(plm)\nm <- plm(`{outcome}` ~ {terms}, data = df, index = c({qs([entity, time])}), model = "{kind}")\nsummary(m)',
            'spss': '',
        },
    }


# ---------------------------------------------------------------- machine learning


def learning(df, outcome, predictors):
    """A forest against a linear model and a naive guess, all judged on data they have not seen."""
    from sklearn.dummy import DummyClassifier, DummyRegressor
    from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
    from sklearn.inspection import permutation_importance
    from sklearn.linear_model import LogisticRegression, Ridge
    from sklearn.model_selection import KFold, StratifiedKFold, cross_validate, train_test_split
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    need(df, [outcome])
    if outcome in predictors:
        raise LabError(_('Болжанатын айнымалы белгілердің ішінде тұр.', 'Целевая переменная указана и среди признаков.'))
    checks = []
    x, _notes = design(df, predictors)
    target = df[outcome]
    classes = not is_numeric_dtype(target) or target.nunique() <= 5
    data = complete(x.assign(_y=target.map(key, na_action='ignore') if classes else target.astype(float)), 40, checks)
    if len(data) > 20_000:
        data = data.sample(20_000, random_state=1)
    x, y = data.drop(columns='_y'), data['_y']
    if classes:
        least = y.value_counts().min()
        if not 2 <= y.nunique() <= 10 or least < 5:
            raise LabError(
                _('Әр сыныпта кемінде 5 бақылау, барлығы 2–10 сынып болуы керек.', 'Нужно от 2 до 10 классов, в каждом не меньше 5 наблюдений.')
            )
        folds = StratifiedKFold(5, shuffle=True, random_state=1)
        scores = {'balanced_accuracy': _('Теңгерілген дәлдік', 'Сбалансированная точность'), 'f1_macro': 'F1 (macro)'}
        models = {
            _('Қарапайым болжам', 'Простейшая догадка'): DummyClassifier(strategy='most_frequent'),
            _('Логистикалық регрессия', 'Логистическая регрессия'): make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000)),
            _('Кездейсоқ орман', 'Случайный лес'): RandomForestClassifier(200, min_samples_leaf=3, random_state=1),
        }
        main, forest = 'balanced_accuracy', 'RandomForestClassifier'
    else:
        folds = KFold(5, shuffle=True, random_state=1)
        scores = {'r2': 'R²', 'neg_mean_absolute_error': 'MAE', 'neg_root_mean_squared_error': 'RMSE'}
        models = {
            _('Қарапайым болжам (орташа)', 'Простейшая догадка (среднее)'): DummyRegressor(),
            _('Сызықтық модель (Ridge)', 'Линейная модель (Ridge)'): make_pipeline(StandardScaler(), Ridge()),
            _('Кездейсоқ орман', 'Случайный лес'): RandomForestRegressor(200, min_samples_leaf=3, random_state=1),
        }
        main, forest = 'r2', 'RandomForestRegressor'
    rows, level = [], {}
    for name, model in models.items():
        result = cross_validate(model, x, y, cv=folds, scoring=list(scores))
        cells = []
        for score in scores:
            values = np.abs(result[f'test_{score}']) if score.startswith('neg') else result[f'test_{score}']
            cells.append(f'{num(values.mean(), 3)} ± {num(values.std(), 3)}')
        level[name] = result[f'test_{main}'].mean()
        rows.append([name, *cells])
    best = max(list(level)[1:], key=level.get)
    learn_x, test_x, learn_y, test_y = train_test_split(x, y, test_size=0.25, random_state=1, stratify=y if classes else None)
    fitted = models[best].fit(learn_x, learn_y)
    importance = permutation_importance(fitted, test_x, test_y, scoring=main, n_repeats=15, random_state=1)
    order = np.argsort(importance.importances_mean)[::-1][:15]
    ranked = [[x.columns[i], num(importance.importances_mean[i], 3), num(importance.importances_std[i], 3)] for i in order]
    figure, axis = plt.subplots(figsize=(5.4, 0.3 * len(order) + 1))
    axis.barh([x.columns[i][:32] for i in order][::-1], importance.importances_mean[order][::-1], color=BLUE, alpha=0.8)
    axis.set_xlabel(_('Белгіні араластырғандағы сапаның төмендеуі', 'Падение качества при перемешивании признака'))
    naive = next(iter(level.values()))
    useful = level[best] - naive > 0.02
    checks.append(small_sample(len(x), max(100, 10 * x.shape[1])))
    title = _('Машиналық оқыту: болжау моделі', 'Машинное обучение: прогнозная модель')
    metric = scores[main]
    return {
        'title': title,
        'method': method(
            _('5 бөлікті кросс-валидация', '5-кратная кросс-валидация'),
            _(
                'Модель көрмеген деректе тексеріледі, сондықтан баға жасанды жоғары болмайды.',
                'Модель проверяется на данных, которых не видела, поэтому оценка не завышена.',
            ),
        ),
        'n': len(x),
        'checks': [c for c in checks if c],
        'tables': [
            table(_(f'Модельдерді салыстыру. Мақсат: {outcome}', f'Сравнение моделей. Цель: {outcome}'), [_('Модель', 'Модель'), *scores.values()], rows, _('5 бөліктің орташасы ± ауытқуы.', 'Среднее ± отклонение по 5 частям.')),
            table(_(f'Белгілердің маңызы ({best})', f'Важность признаков ({best})'), [_('Белгі', 'Признак'), _('Маңызы', 'Важность'), 'SD'], ranked),
        ],
        'charts': [chart(_('Белгілердің маңызы', 'Важность признаков'), figure)],
        'summary': [
            _(f'Ең жақсы модель — {best}: {metric} = {num(level[best], 3)}, қарапайым болжамда {num(naive, 3)}.', f'Лучшая модель — {best}: {metric} = {num(level[best], 3)}, у простейшей догадки {num(naive, 3)}.')
            if useful
            else _(f'Модельдер қарапайым болжамнан іс жүзінде асып түспеді ({metric} = {num(level[best], 3)}).', f'Модели практически не превзошли простейшую догадку ({metric} = {num(level[best], 3)}).')
        ],
        'recommendations': [
            _('Белгінің маңызы оның себеп екенін білдірмейді: ол тек болжамға көмегін көрсетеді.', 'Важность признака не означает причину: она показывает лишь вклад в прогноз.')
        ],
        'code': {
            'python': f'from sklearn.ensemble import {forest}\nfrom sklearn.model_selection import cross_val_score\n'
            f'd = df[[{qs([outcome, *predictors])}]].dropna()\nX = pd.get_dummies(d[[{qs(predictors)}]], drop_first=True, dtype=float)\n'
            f'cross_val_score({forest}(200, min_samples_leaf=3, random_state=1), X, d[{q(outcome)}], cv=5, scoring="{main}").mean()',
            'r': f'library(randomForest)\nrandomForest({"factor(`" + outcome + "`)" if classes else "`" + outcome + "`"} ~ {" + ".join(f"`{c}`" for c in predictors)}, data = na.omit(df[c({qs([outcome, *predictors])})]), importance = TRUE)',
            'spss': '',
        },
    }
