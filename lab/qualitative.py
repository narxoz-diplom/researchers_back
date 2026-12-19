"""Interviews and open answers. AI proposes codes; here every quote is looked up and everything is counted."""

import itertools
import re
from collections import Counter

from common import BLUE, LabError, _, chart, check, method, need, plt, table, unit

STOP = set(
    'және мен бен пен үшін бұл сол осы бір да де та те ол біз сіз олар менің оның деп бар жоқ емес еді екен болды болып '
    'болады бойынша туралы кейін дейін арқылы сияқты тек қана көп өте ғой ал бірақ немесе не әр барлық керек '
    'и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее мне было вот от меня еще '
    'нет о из ему теперь когда даже ну ли если уже или ни быть был него до вас они тут где есть надо ней для мы тебя их '
    'чем была сам чтоб без будто чего раз тоже себе под будет тогда кто этот того потому этого какой ним здесь этом один '
    'мой тем чтобы нее были куда зачем всех при наконец два об другой хоть после над больше тот через эти нас про всего '
    'них какая много разве эту моя свою этой перед иногда лучше чуть том нельзя такой им более всегда это очень также '
    'the a an and or of to in is are was were be been it this that for on with as at by from we you they he she i not but '
    'have has had do does did so if then than there their our your my me us them can will would about very just'.split()
)
MOODS = ('positive', 'neutral', 'negative', 'mixed')


def segments(text):
    """Paragraphs; a very long one is cut at sentence ends so that a quote can be traced to its place."""
    out = []
    for part in re.split(r'\n\s*\n|\n', text):
        part = re.sub(r'\s+', ' ', part).strip()
        while len(part) > 1200:
            cut = max(part.rfind(mark, 300, 1200) for mark in ('. ', '? ', '! ', '… '))
            cut = cut + 1 if cut > 0 else 1200
            out.append(part[:cut].strip())
            part = part[cut:].strip()
        if part:
            out.append(part)
    return out


def answers(df, column):
    need(df, [column])
    values = df[column].dropna().astype(str).map(lambda v: re.sub(r'\s+', ' ', v).strip())
    rows = [v[:3000] for v in values if v]
    if not rows:
        raise LabError(_(f'«{column}» бағанында мәтін жоқ.', f'В столбце «{column}» нет текста.'))
    return rows


def plain(text):
    text = text.lower().replace('ё', 'е')
    return re.sub(r'\W+', ' ', text).strip()


def words(parts):
    found = Counter()
    for part in parts:
        found.update(w for w in re.findall(r'[^\W\d_]{3,}', part.lower()) if w not in STOP)
    return found


def code(parts, themes, skipped=0):
    """themes: [{name, description, codes: [{name, quotes: [{segment, text, mood}]}]}] as AI returned them."""
    clean = [plain(p) for p in parts]
    kept, lost, taken = [], 0, {}
    for theme in themes or []:
        title = str(theme.get('name') or '').strip()[:120]
        for item in theme.get('codes') or []:
            name = str(item.get('name') or '').strip()[:120]
            for quote in item.get('quotes') or []:
                text = str(quote.get('text') or '').strip().strip('«»"“”')
                wanted, place = plain(text), quote.get('segment')
                if not title or not name or len(wanted) < 3:
                    lost += 1
                    continue
                # AI may name the wrong place; a quote that is nowhere in the text is thrown away.
                places = [place - 1] if isinstance(place, int) and 0 < place <= len(clean) and wanted in clean[place - 1] else []
                places = places or [i for i, c in enumerate(clean) if wanted in c][:1]
                if not places:
                    lost += 1
                    continue
                key = (title, name, places[0], wanted)
                if key in taken:
                    continue
                taken[key] = True
                mood = quote.get('mood') if quote.get('mood') in MOODS else 'neutral'
                kept.append({'theme': title, 'code': name, 'place': places[0], 'text': text[:400], 'mood': mood})
    if not kept:
        raise LabError(
            _(
                'Мәтіннен дәлелденген дәйексөз табылмады. Қайта іске қосып көріңіз.',
                'Подтверждённых цитат в тексте не нашлось. Попробуйте запустить ещё раз.',
            )
        )
    described = {str(t.get('name') or '').strip()[:120]: str(t.get('description') or '')[:400] for t in themes}
    names = {m: n for m, n in zip(MOODS, (_('оң', 'позитивная'), _('бейтарап', 'нейтральная'), _('теріс', 'негативная'), _('аралас', 'смешанная')))}
    total = len(parts)
    where = lambda rows: len({r['place'] for r in rows})  # noqa: E731
    by_theme = {t: [r for r in kept if r['theme'] == t] for t in dict.fromkeys(r['theme'] for r in kept)}
    order = sorted(by_theme, key=lambda t: -where(by_theme[t]))
    theme_rows, code_rows, quote_rows = [], [], []
    for title in order:
        rows = by_theme[title]
        moods = Counter(r['mood'] for r in rows)
        theme_rows.append([title, described.get(title, ''), where(rows), f'{where(rows) / total:.0%}', *(moods[m] for m in MOODS)])
        codes = {c: [r for r in rows if r['code'] == c] for c in dict.fromkeys(r['code'] for r in rows)}
        for name in sorted(codes, key=lambda c: -where(codes[c])):
            code_rows.append([title, name, len(codes[name]), where(codes[name])])
            for r in codes[name][:3]:
                quote_rows.append([title, name, f'«{r["text"]}»', r['place'] + 1, names[r['mood']]])
    pairs = Counter()
    for place in {r['place'] for r in kept}:
        pairs.update(itertools.combinations(sorted({r['theme'] for r in kept if r['place'] == place}), 2))
    frequent = words(parts).most_common(25)
    covered = where(kept)
    segment = _('Үзінді', 'Фрагмент')
    tables = [
        table(
            _('Тақырыптар', 'Темы'),
            [_('Тақырып', 'Тема'), _('Мағынасы', 'Смысл'), _('Үзінді', 'Фрагментов'), '%', *(names[m] for m in MOODS)],
            theme_rows,
            _('% — барлық үзіндідегі үлесі; бір үзіндіде бірнеше тақырып болуы мүмкін.', '% — доля всех фрагментов; в одном фрагменте может быть несколько тем.'),
        ),
        table(_('Кодтар', 'Коды'), [_('Тақырып', 'Тема'), _('Код', 'Код'), _('Дәйексөз', 'Цитат'), _('Үзінді', 'Фрагментов')], code_rows),
        table(_('Дәйексөздер', 'Цитаты'), [_('Тақырып', 'Тема'), _('Код', 'Код'), _('Дәйексөз', 'Цитата'), segment + ' №', _('Реңк', 'Тональность')], quote_rows),
    ]
    if pairs:
        tables.append(table(_('Қатар кездесетін тақырыптар', 'Темы, встречающиеся вместе'), [_('Тақырыптар', 'Темы'), _('Үзінді', 'Фрагментов')], [[f'{a} + {b}', n] for (a, b), n in pairs.most_common(12)]))
    tables.append(table(_('Жиі сөздер (контент-талдау)', 'Частые слова (контент-анализ)'), [_('Сөз', 'Слово'), 'n'], frequent))
    figure, axis = plt.subplots(figsize=(5.6, 0.38 * len(order) + 1))
    axis.barh([t[:40] for t in order][::-1], [where(by_theme[t]) for t in order][::-1], color=BLUE, alpha=0.85)
    axis.set_xlabel(_('Үзінді саны', 'Число фрагментов'))
    checks = [
        check(
            _('Дәйексөздерді тексеру', 'Проверка цитат'),
            'ok' if lost == 0 else 'info',
            _(f'Мәтіннен табылды: {len(kept)}, табылмай алынып тасталды: {lost}.', f'Найдено в тексте: {len(kept)}, отброшено ненайденных: {lost}.'),
        ),
        check(
            _('Қамту', 'Охват'),
            'ok' if covered / total >= 0.5 else 'info',
            _(f'{total} үзіндінің {covered}-і кодталды.', f'Закодировано фрагментов: {covered} из {total}.'),
        ),
    ]
    if skipped:
        checks.append(check(_('Көлем', 'Объём'), 'warn', _(f'Мәтін тым ұзын: соңғы {skipped} үзінді талданбады.', f'Текст слишком длинный: последние {skipped} фрагментов не проанализированы.')))
    if total < 10:
        checks.append(check(_('Материал аз', 'Мало материала'), 'warn', _(f'Тек {total} үзінді: тақырыптар толық болмауы мүмкін.', f'Всего фрагментов: {total}, темы могут быть неполными.')))
    top = order[0]
    name = _('Сапалық талдау', 'Качественный анализ')
    return {
        'title': name,
        'method': method(
            _('Тақырыптық талдау және кодтау', 'Тематический анализ и кодирование'),
            _(
                'Кодтар мен тақырыптарды AI ұсынды. Әр дәйексөз мәтіннен ізделіп тексерілді, сандарды бағдарлама санады.',
                'Коды и темы предложил ИИ. Каждая цитата найдена в тексте, подсчёты сделала программа.',
            ),
        ),
        'n': total,
        'checks': checks,
        'tables': tables,
        'charts': [chart(_('Тақырыптардың таралуы', 'Распространённость тем'), figure)],
        'summary': [
            _(
                f'{len(order)} тақырып, {len(code_rows)} код, {len(kept)} дәйексөз. Ең жиісі — «{top}»: {where(by_theme[top])} үзінді ({where(by_theme[top]) / total:.0%}).',
                f'Тем: {len(order)}, кодов: {len(code_rows)}, цитат: {len(kept)}. Самая частая — «{top}»: {where(by_theme[top])} фрагм. ({where(by_theme[top]) / total:.0%}).',
            )
        ],
        'recommendations': [
            _(
                'AI кодтауын екінші зерттеуші мәтіннің бір бөлігінде тексеріп, келісім деңгейін (Cohen κ) мақалада көрсеткені жөн.',
                'Кодирование ИИ стоит проверить второму исследователю на части текста и привести в статье согласие (κ Коэна).',
            ),
            _('Жиілік тақырыптың маңызын білдірмейді: сапалық зерттеуде мағынасы бірінші орында.', 'Частота не равна важности темы: в качественном исследовании на первом месте смысл.'),
        ],
        'code': {'python': '', 'r': '', 'spss': ''},
    }


def agreement(df, first, second):
    """Cohen's kappa between two coders."""
    from basic import key
    from common import complete, num

    need(df, [first, second])
    checks = []
    data = complete(df[[first, second]], 10, checks)
    a, b = data[first].map(key), data[second].map(key)
    levels = sorted(set(a) | set(b))
    n, seen = len(data), float((a == b).mean())
    chance = sum(float((a == v).mean()) * float((b == v).mean()) for v in levels)
    if chance == 1:
        raise LabError(_('Екі кодтаушы да бір ғана мән қойған.', 'Оба кодировщика поставили одно значение.'))
    kappa = (seen - chance) / (1 - chance)
    error = (seen * (1 - seen) / (n * (1 - chance) ** 2)) ** 0.5
    word = _('өте жоғары', 'почти полное') if kappa > 0.8 else _('жақсы', 'существенное') if kappa > 0.6 else _('орташа', 'умеренное') if kappa > 0.4 else _('төмен', 'слабое')
    interval = f'[{unit(kappa - 1.96 * error)}, {unit(min(1, kappa + 1.96 * error))}]'
    name = _('Кодтаушылар келісімі (Cohen κ)', 'Согласие кодировщиков (κ Коэна)')
    counts = data.assign(a=a, b=b).groupby(['a', 'b']).size()
    return {
        'title': name,
        'method': method(name, _('Екі адамның бір материалды қаншалықты бірдей кодтағанын көрсетеді.', 'Показывает, насколько одинаково два человека закодировали материал.')),
        'n': n,
        'checks': checks,
        'tables': [
            table(name, ['κ', '95% CI', _('Сәйкестік', 'Совпадение'), 'n'], [[unit(kappa, 3), interval, f'{seen:.1%}', n]]),
            table(_('Сәйкестік кестесі', 'Таблица совпадений'), [f'{first} \\ {second}', *levels], [[v, *(int(counts.get((v, w), 0)) for w in levels)] for v in levels]),
        ],
        'charts': [],
        'summary': [_(f'Келісім {word}: κ = {unit(kappa)}, 95% CI {interval}, n = {num(n, 0)}.', f'Согласие {word}: κ = {unit(kappa)}, 95% CI {interval}, n = {num(n, 0)}.')],
        'recommendations': [],
        'code': {
            'python': f'from sklearn.metrics import cohen_kappa_score\nd = df[[{first!r}, {second!r}]].dropna()\ncohen_kappa_score(d.iloc[:, 0], d.iloc[:, 1])',
            'r': f'library(psych)\ncohen.kappa(df[c({first!r}, {second!r})])',
            'spss': f'CROSSTABS\n  /TABLES={first} BY {second}\n  /STATISTICS=KAPPA.',
        },
    }
