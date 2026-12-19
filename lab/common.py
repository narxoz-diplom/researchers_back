"""What every analysis needs: the language of the texts, number formats, charts, result parts."""

import base64
import io
import json
import math

import matplotlib

matplotlib.use('Agg')
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

BLUE, GREY = '#2563eb', '#94a3b8'
PALETTE = [BLUE, '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16']
plt.rcParams.update(
    {
        'figure.dpi': 110,
        'font.size': 9,
        'axes.spines.top': False,
        'axes.spines.right': False,
        'axes.prop_cycle': matplotlib.cycler(color=PALETTE),
    }
)

_lang = 'kk'


class LabError(Exception):
    """Shown to the user as it is, so it says what to change."""


def set_lang(lang):
    global _lang
    _lang = 'ru' if lang == 'ru' else 'kk'


def _(kk, ru):
    return ru if _lang == 'ru' else kk


def num(value, digits=2):
    if value is None or not math.isfinite(value):
        return '—'
    text = f'{value:.{digits}f}'
    return text[1:] if text.startswith('-') and float(text) == 0 else text


def unit(value, digits=2):
    """APA: no leading zero for what cannot exceed 1 (r, p, R², α)."""
    text = num(value, digits)
    return text.replace('0.', '.', 1) if text.lstrip('-').startswith('0.') else text


def p_cell(p):
    if p is None or not math.isfinite(p):
        return '—'
    return '< .001' if p < 0.001 else unit(p, 3)


def p_text(p):
    cell = p_cell(p)
    return f'p {cell}' if cell.startswith('<') else f'p = {cell}'


def stars(p):
    return '***' if p < 0.001 else '**' if p < 0.01 else '*' if p < 0.05 else ''


def ci(low, high, digits=2, fmt=num):
    return f'[{fmt(low, digits)}, {fmt(high, digits)}]'


def table(title, columns, rows, note=''):
    return {
        'title': title,
        'columns': [str(c) for c in columns],
        'rows': [['' if c is None else str(c) for c in row] for row in rows],
        'note': note,
    }


def check(name, status, text):
    """status: ok | warn | fail | info"""
    return {'name': name, 'status': status, 'text': text}


def chart(title, figure):
    buffer = io.BytesIO()
    figure.savefig(buffer, format='png', bbox_inches='tight')
    plt.close(figure)
    return {'title': title, 'png': base64.b64encode(buffer.getvalue()).decode()}


def q(name):
    """A column name as a string literal of Python and R code."""
    return json.dumps(str(name), ensure_ascii=False)


def qs(names):
    return ', '.join(q(n) for n in names)


def spss(name):
    """SPSS variable names: no spaces or signs, so the syntax matches a file saved as .sav."""
    clean = ''.join(c if c.isalnum() or c == '_' else '_' for c in str(name))[:60]
    return clean if clean[:1].isalpha() else f'v_{clean}'


def need(df, columns):
    for column in columns:
        if column not in df.columns:
            raise LabError(_(f'Файлда «{column}» айнымалысы жоқ.', f'В файле нет переменной «{column}».'))


def numeric(df, columns):
    """The columns as numbers; a text column among them is the user's mistake, not a silent loss."""
    need(df, columns)
    out = pd.DataFrame(index=df.index)
    for column in columns:
        values = pd.to_numeric(df[column], errors='coerce').astype(float)
        if values.notna().sum() < 0.8 * df[column].notna().sum() or values.notna().sum() == 0:
            raise LabError(
                _(
                    f'«{column}» сандық айнымалы емес. Бұл талдауға сандық айнымалы таңдаңыз.',
                    f'«{column}» — не числовая переменная. Для этого анализа выберите числовую.',
                )
            )
        out[column] = values.replace([np.inf, -np.inf], np.nan)
    return out


def complete(data, minimum, checks):
    """Rows with all the needed values. Tells how many were left out and whether enough remain."""
    rows = data.dropna()
    lost = len(data) - len(rows)
    share = lost / len(data) if len(data) else 0
    name = _('Бос мәндер', 'Пропуски')
    if lost == 0:
        checks.append(check(name, 'ok', _('Бос мән жоқ.', 'Пропусков нет.')))
    else:
        checks.append(
            check(
                name,
                'warn' if share > 0.05 else 'info',
                _(
                    f'Бос мәні бар {lost} жол ({share:.1%}) есепке алынбады.',
                    f'Строки с пропусками не вошли в расчёт: {lost} ({share:.1%}).',
                )
                + (
                    _(
                        ' Үлесі 5%-дан көп: бос мәндердің кездейсоқ екенін тексеріңіз.',
                        ' Доля больше 5%: проверьте, случайны ли пропуски.',
                    )
                    if share > 0.05
                    else ''
                ),
            )
        )
    if len(rows) < minimum:
        raise LabError(
            _(
                f'Дерек жеткіліксіз: толық толтырылған {len(rows)} жол бар, кемінде {minimum} керек.',
                f'Недостаточно данных: полностью заполненных строк {len(rows)}, нужно не меньше {minimum}.',
            )
        )
    return rows


def vary(data):
    for column in data.columns:
        if data[column].nunique() < 2:
            raise LabError(
                _(
                    f'«{column}» барлық жолда бірдей мән алады, онымен есеп жүргізуге болмайды.',
                    f'«{column}» принимает одно и то же значение во всех строках, считать по ней нельзя.',
                )
            )


def outliers(values):
    """Tukey's fences, 1.5 IQR."""
    values = values.dropna()
    q1, q3 = np.percentile(values, [25, 75]) if len(values) else (0, 0)
    gap = 1.5 * (q3 - q1)
    return int(((values < q1 - gap) | (values > q3 + gap)).sum()) if gap > 0 else 0


def outlier_check(data):
    found = {c: outliers(data[c]) for c in data.columns}
    found = {c: n for c, n in found.items() if n}
    name = _('Шеткі мәндер (1,5 IQR)', 'Выбросы (1,5 IQR)')
    if not found:
        return check(name, 'ok', _('Табылған жоқ.', 'Не найдены.'))
    listed = ', '.join(f'{c} — {n}' for c, n in list(found.items())[:8])
    many = any(n > 0.05 * len(data) for n in found.values())
    return check(
        name,
        'warn' if many else 'info',
        listed + _('. Есептен алынған жоқ: қате ме, шынайы мән бе, тексеріңіз.', '. Не удалены: проверьте, ошибка это или реальные значения.'),
    )


def normality(values):
    """(is it close enough to normal, what was found). Shapiro for small samples, shape for large ones."""
    from scipy import stats

    values = np.asarray(values, float)
    skew, kurt = stats.skew(values, bias=False), stats.kurtosis(values, bias=False)
    shape = _(f'асимметрия {num(skew)}, эксцесс {num(kurt)}', f'асимметрия {num(skew)}, эксцесс {num(kurt)}')
    if 3 <= len(values) <= 50:
        w, p = stats.shapiro(values)
        return p >= 0.05, f'Shapiro–Wilk W = {unit(w, 3)}, {p_text(p)}; {shape}'
    return abs(skew) < 2 and abs(kurt) < 7, shape


def method(name, why):
    return {'name': name, 'why': why}


def small_sample(n, enough):
    if n >= enough:
        return None
    return check(
        _('Іріктеме көлемі', 'Объём выборки'),
        'warn',
        _(
            f'n = {n}, бұл әдіске әдетте кемінде {enough} бақылау ұсынылады. Нәтижені алдын ала қорытынды деп қараңыз.',
            f'n = {n}, для этого метода обычно рекомендуют не меньше {enough} наблюдений. Считайте результат предварительным.',
        ),
    )


NOT_CAUSAL = (
    'Бұл байланыс себеп-салдарды дәлелдемейді: ол үшін эксперимент немесе арнайы зерттеу дизайны керек.',
    'Эта связь не доказывает причинности: для неё нужен эксперимент или специальный дизайн исследования.',
)
