"""Confirmatory factor analysis. The calculation is lavaan's, in R; here it is checked and laid out."""

import json
import os

import numpy as np

import rscript
from common import LabError, _, check, ci, method, num, p_cell, p_text, qs, small_sample, table, unit
from scales import items


def cfa(df, factors):
    names = [str(f.get('name') or '').strip() for f in factors or []]
    blocks = [list(dict.fromkeys(f.get('items') or [])) for f in factors or []]
    if not names or not all(names) or len(set(names)) != len(names):
        raise LabError(_('Факторлардың атауы бос немесе қайталанады.', 'Названия факторов пустые или повторяются.'))
    if any(len(b) < (3 if len(blocks) == 1 else 2) for b in blocks):
        raise LabError(
            _(
                'Бір факторлы модельде 3, көп факторлыда әр факторға кемінде 2 айнымалы керек.',
                'В модели с одним фактором нужно 3 переменные, с несколькими — не меньше 2 на каждый.',
            )
        )
    columns = [c for b in blocks for c in b]
    if len(set(columns)) != len(columns):
        raise LabError(_('Бір айнымалы екі факторда тұр.', 'Одна переменная указана в двух факторах.'))
    checks = []
    data = items(df, columns, 3, checks, 50)
    levels = data.nunique().max()
    ordered = bool(levels <= 5)
    data.set_axis([f'x{i}' for i in range(len(columns))], axis=1).to_csv('data.csv', index=False)
    with open('in.json', 'w', encoding='utf-8') as file:
        json.dump({'items': [[columns.index(c) for c in b] for b in blocks], 'ordered': ordered}, file)
    code, printed = rscript.run(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cfa.R'), 120)
    if code or not os.path.exists('out.json'):
        print(printed)
        raise LabError(_('CFA есептелмеді: модельді немесе деректі тексеріңіз.', 'CFA не посчитан: проверьте модель или данные.'))
    with open('out.json', encoding='utf-8') as file:
        out = json.load(file)
    if not out['converged']:
        raise LabError(
            _('Модель жинақталмады: іріктеме аз немесе құрылым деректен тым алшақ.', 'Модель не сошлась: мала выборка или структура далека от данных.')
        )
    fit, n = out['fit'], len(data)
    factor_of = {f'F{i + 1}': name for i, name in enumerate(names)}
    item_of = {f'x{i}': c for i, c in enumerate(columns)}
    by_factor = {name: [] for name in names}
    rows, weak = [], []
    for line in out['loadings']:
        name, item, value = factor_of[line['lhs']], item_of[line['rhs']], line['est.std']
        by_factor[name].append(value)
        if abs(value) < 0.5:
            weak.append(item)
        rows.append([name, item, unit(value, 3), num(line['se'], 3), num(line['z']), p_cell(line['pvalue']), ci(line['ci.lower'], line['ci.upper'], 3, unit)])
    quality, low = [], []
    for name, values in by_factor.items():
        v = np.array(values)
        composite, ave = v.sum() ** 2 / (v.sum() ** 2 + (1 - v**2).sum()), (v**2).mean()
        quality.append([name, len(v), unit(composite, 3), unit(ave, 3), unit(np.sqrt(ave), 3)])
        if composite < 0.7 or ave < 0.5:
            low.append(name)
    good = fit['cfi'] >= 0.95 and fit['rmsea'] <= 0.06 and fit['srmr'] <= 0.08
    fair = fit['cfi'] >= 0.9 and fit['rmsea'] <= 0.08 and fit['srmr'] <= 0.1
    word = _('жақсы', 'хорошее') if good else _('қанағаттанарлық', 'приемлемое') if fair else _('жеткіліксіз', 'недостаточное')
    checks += [
        check(_('Модельдің дерекке сәйкестігі', 'Согласие модели с данными'), 'ok' if good else 'warn' if fair else 'fail', _(f'{word}.', f'{word}.')),
        small_sample(n, max(200, 10 * len(columns))),
    ]
    if not out['proper']:
        checks.append(
            check(
                _('Шешімнің дұрыстығы', 'Допустимость решения'),
                'fail',
                _('Теріс дисперсия немесе 1-ден асқан корреляция бар: нәтижеге сүйенбеңіз.', 'Есть отрицательная дисперсия или корреляция больше 1: опираться на результат нельзя.'),
            )
        )
    tables = [
        table(
            _('Сәйкестік индекстері', 'Индексы согласия'),
            ['χ²', 'df', 'p', 'CFI', 'TLI', 'RMSEA', '90% CI', 'SRMR'] + (['AIC', 'BIC'] if 'aic' in fit else []),
            [[num(fit['chisq']), num(fit['df'], 0), p_cell(fit['pvalue']), unit(fit['cfi'], 3), unit(fit['tli'], 3), unit(fit['rmsea'], 3), ci(fit['rmsea_ci_lower'], fit['rmsea_ci_upper'], 3, unit), unit(fit['srmr'], 3)] + ([num(fit['aic'], 1), num(fit['bic'], 1)] if 'aic' in fit else [])],
            _('Жақсы: CFI ≥ 0,95, RMSEA ≤ 0,06, SRMR ≤ 0,08.', 'Хорошо: CFI ≥ 0,95, RMSEA ≤ 0,06, SRMR ≤ 0,08.'),
        ),
        table(_('Стандартталған жүктемелер', 'Стандартизованные нагрузки'), [_('Фактор', 'Фактор'), _('Айнымалы', 'Переменная'), 'λ', 'SE', 'z', 'p', '95% CI'], rows),
        table(_('Сенімділік және валидтілік', 'Надёжность и валидность'), [_('Фактор', 'Фактор'), _('Саны', 'Вопросов'), 'CR', 'AVE', '√AVE'], quality, 'CR ≥ 0,70, AVE ≥ 0,50.'),
    ]
    if out.get('factors'):
        tables.append(
            table(
                _('Факторлар корреляциясы', 'Корреляции факторов'),
                [_('Жұп', 'Пара'), 'r', 'p'],
                [[f'{factor_of[x["lhs"]]} ↔ {factor_of[x["rhs"]]}', unit(x['est.std'], 3), p_cell(x['pvalue'])] for x in out['factors']],
                _('r әр фактордың √AVE мәнінен аз болуы керек (Форнелл–Ларкер).', 'r должна быть меньше √AVE каждого фактора (Форнелл–Ларкер).'),
            )
        )
    recommendations = []
    if out.get('modify'):
        both = factor_of | item_of
        rows = [[f'{both[x["lhs"]]} {"↔" if x["op"] == "~~" else "→"} {both[x["rhs"]]}', num(x['mi'])] for x in out['modify']]
        tables.append(table(_('Модификация индекстері (> 10)', 'Индексы модификации (> 10)'), [_('Байланыс', 'Связь'), 'MI'], rows))
        recommendations.append(
            _('Модификация индексі бойынша байланысты тек теориялық негізі болса қосыңыз.', 'Добавляйте связь по индексу модификации, только если у неё есть теоретическое основание.')
        )
    if weak:
        recommendations.append(_(f'Жүктемесі 0,50-ден аз: {", ".join(weak)}.', f'Нагрузка меньше 0,50: {", ".join(weak)}.'))
    if low:
        recommendations.append(_(f'CR немесе AVE шекке жетпеді: {", ".join(low)}.', f'CR или AVE не дотянули до порога: {", ".join(low)}.'))
    estimator = 'WLSMV' if ordered else 'MLR'
    stat = f'χ²({num(fit["df"], 0)}) = {num(fit["chisq"])}, {p_text(fit["pvalue"])}, CFI = {unit(fit["cfi"], 3)}, TLI = {unit(fit["tli"], 3)}, RMSEA = {unit(fit["rmsea"], 3)}, 90% CI {ci(fit["rmsea_ci_lower"], fit["rmsea_ci_upper"], 3, unit)}, SRMR = {unit(fit["srmr"], 3)}'
    name = _('Растаушы факторлық талдау (CFA)', 'Конфирматорный факторный анализ (CFA)')
    model = '\n'.join(f'  F{i + 1} =~ ' + ' + '.join(f'`{c}`' for c in b) for i, b in enumerate(blocks))
    extra = f', ordered = c({qs(columns)}), estimator = "WLSMV"' if ordered else ', estimator = "MLR"'
    return {
        'title': name,
        'method': method(
            f'{name}: R, lavaan {out["version"]}, {estimator}',
            _('Алдын ала берілген құрылымның дерекке сәйкестігі тексеріледі.', 'Проверяется, согласуется ли заранее заданная структура с данными.')
            + (
                _(' Жауаптар 5 деңгейден аспайды, сондықтан реттік айнымалыларға арналған WLSMV алынды.', ' Уровней ответа не больше 5, поэтому взят WLSMV для порядковых данных.')
                if ordered
                else _(' MLR қалыпты таралудан ауытқуға төзімді.', ' MLR устойчив к отклонениям от нормальности.')
            ),
        ),
        'n': n,
        'checks': [c for c in checks if c],
        'tables': tables,
        'charts': [],
        'summary': [_(f'Модельдің сәйкестігі {word}: {stat}.', f'Согласие модели {word}: {stat}.')],
        'recommendations': recommendations,
        'code': {
            'python': '',
            'r': f'library(lavaan)\nmodel <- \'\n{model}\n\'\nfit <- cfa(model, df{extra}, std.lv = TRUE)\nsummary(fit, fit.measures = TRUE, standardized = TRUE)',
            'spss': '',
        },
    }
