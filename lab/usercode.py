"""Runs the user's own Python or R code. Safety comes from sandbox.py and the container, not from here."""

import ast
import base64
import contextlib
import glob
import io
import os
import traceback
import warnings

import pandas as pd

import rscript
from common import LabError, _, chart, plt, table

MAX_TEXT, MAX_CHARTS, MAX_ROWS = 60_000, 12, 200

R_HEAD = """options(bitmapType = "cairo", device = function(...) png("plot%03d.png", width = 900, height = 620, res = 130), warn = 1)
df <- read.csv("data.csv", check.names = FALSE, stringsAsFactors = FALSE, fileEncoding = "UTF-8")
for (.e in parse("user.R", encoding = "UTF-8")) { .r <- withVisible(eval(.e)); if (.r$visible) print(.r$value) }
invisible(try(dev.off(), silent = TRUE))
"""


def frame(name, value):
    value = value.to_frame() if isinstance(value, pd.Series) else value
    shown = value.head(MAX_ROWS)
    if not isinstance(shown.index, pd.RangeIndex):
        shown = shown.reset_index()
    rows = [[f'{v:.4g}' if isinstance(v, float) else v for v in row] for row in shown.itertuples(index=False)]
    note = _(f'Алғашқы {MAX_ROWS} жол, барлығы {len(value)}.', f'Первые {MAX_ROWS} строк из {len(value)}.') if len(value) > MAX_ROWS else ''
    return table(name, list(shown.columns)[:40], [row[:40] for row in rows], note)


def python(df, code):
    import plotly.graph_objects as go
    import plotly.io as pio

    figures, tables, printed, failed = [], [], io.StringIO(), ''

    def keep(figure):
        if len(figures) < MAX_CHARTS and not any(f is figure for f in figures):
            figures.append(figure)

    pio.renderers.default = 'json'
    go.Figure.show = lambda self, *_args, **_options: keep(self)
    plt.show = lambda *_args, **_options: None
    scope = {'__name__': '__main__', 'df': df, 'pd': pd, 'plt': plt}
    import numpy as np

    scope['np'] = np
    last = None
    with contextlib.redirect_stdout(printed), contextlib.redirect_stderr(printed), warnings.catch_warnings():
        warnings.simplefilter('default')
        try:
            tree = ast.parse(code, 'code.py')
            # As in a notebook: the value of the last line is shown.
            tail = tree.body.pop() if tree.body and isinstance(tree.body[-1], ast.Expr) else None
            exec(compile(tree, 'code.py', 'exec'), scope)
            if tail is not None:
                last = eval(compile(ast.Expression(tail.value), 'code.py', 'eval'), scope)
        except SystemExit:
            pass
        except BaseException as error:
            failed = ''.join(
                traceback.format_exception(type(error), error, next_frame(error.__traceback__), limit=6)
            )
        if isinstance(last, (pd.DataFrame, pd.Series)):
            tables.append(frame(_('Соңғы жолдың нәтижесі', 'Результат последней строки'), last))
        elif isinstance(last, go.Figure):
            keep(last)
        elif last is not None and not failed and not type(last).__module__.startswith('matplotlib'):
            print(last)
    name = scope.get('result')
    if isinstance(name, (pd.DataFrame, pd.Series)) and name is not last:
        tables.append(frame('result', name))
    charts = [chart(_(f'График {i + 1}', f'График {i + 1}'), plt.figure(n)) for i, n in enumerate(plt.get_fignums()[:MAX_CHARTS])]
    charts += [{'title': f.layout.title.text or _(f'{i + 1}-график', f'График {i + 1}'), 'plotly': f.to_json()} for i, f in enumerate(figures) if len(f.to_json()) < 3_000_000]
    return outcome('Python', code, printed.getvalue(), failed, tables, charts)


def next_frame(trace):
    """Only the user's own lines: where the lab's code sits is of no use to them."""
    while trace is not None and trace.tb_frame.f_code.co_filename != 'code.py':
        trace = trace.tb_next
    return trace


def r(df, code, seconds):
    df.to_csv('data.csv', index=False, encoding='utf-8')
    for name, text in (('user.R', code), ('main.R', R_HEAD)):
        with open(name, 'w', encoding='utf-8') as file:
            file.write(text)
    status, printed = rscript.run('main.R', seconds)
    charts = []
    for path in sorted(glob.glob('plot*.png'))[:MAX_CHARTS]:
        if os.path.getsize(path) > 500:
            with open(path, 'rb') as file:
                charts.append({'title': _(f'График {len(charts) + 1}', f'График {len(charts) + 1}'), 'png': base64.b64encode(file.read()).decode()})
    return outcome('R', code, printed, _('Код қатемен тоқтады.', 'Код остановился с ошибкой.') if status else '', [], charts)


def outcome(language, code, printed, failed, tables, charts):
    if len(printed) > MAX_TEXT:
        printed = printed[:MAX_TEXT] + _('\n… шығыс қысқартылды', '\n… вывод сокращён')
    if not failed and not (printed.strip() or tables or charts):
        printed = _('Код орындалды, бірақ ештеңе шығармады. print() қосыңыз.', 'Код выполнен, но ничего не вывел. Добавьте print().')
    return {
        'title': _(f'{language} коды', f'Код {language}'),
        'method': {'name': language, 'why': _('Код серверде оқшауланған ортада орындалды.', 'Код выполнен на сервере в изолированной среде.')},
        'n': None,
        'checks': [],
        'tables': tables,
        'charts': charts,
        'summary': [],
        'output': printed,
        'failed': failed[-4000:],
        'recommendations': [],
        'code': {'python': code if language == 'Python' else '', 'r': code if language == 'R' else '', 'spss': ''},
    }


def execute(df, language, code, seconds):
    if not str(code or '').strip():
        raise LabError(_('Код бос.', 'Код пустой.'))
    return r(df, code, seconds) if language == 'r' else python(df, code)
