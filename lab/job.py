"""One job: a JSON request on stdin, a JSON answer on stdout. Started by server.py in its own process."""

import base64
import json
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

if __name__ == '__main__':
    import sandbox

    sandbox.lock()
    os.chdir(os.environ['HOME'])
    if os.path.isdir(f'{HERE}/fonts'):  # matplotlib's list of fonts, made when the image was built
        shutil.copytree(f'{HERE}/fonts', os.environ['MPLCONFIGDIR'], dirs_exist_ok=True)

import common  # noqa: E402
from common import LabError, _  # noqa: E402


def analyse(name, df, p):
    import basic
    import models
    import pls
    import qualitative
    import scales

    columns = p.get('columns') or []
    value, group = p.get('value'), p.get('group')
    if name == 'cfa':
        import cfa

        return cfa.cfa(df, p.get('factors'))
    run = {
        'descriptive': lambda: basic.descriptive(df, columns),
        'correlation': lambda: basic.correlation(df, columns, p.get('method') or 'auto'),
        'ttest': lambda: basic.ttest(df, p.get('design') or 'independent', value, group, p.get('second'), p.get('mu') or 0),
        'anova': lambda: basic.anova(df, value, group, p.get('second')),
        'chi_square': lambda: basic.chi_square(df, value, group),
        'nonparametric': lambda: basic.nonparametric(df, p.get('design') or 'mannwhitney', value, group, columns),
        'regression': lambda: models.linear(df, value, columns),
        'logistic': lambda: models.logistic(df, value, columns),
        'panel': lambda: models.panel(df, value, columns, p.get('entity'), p.get('time')),
        'learning': lambda: models.learning(df, value, columns),
        'reliability': lambda: scales.reliability(df, columns),
        'efa': lambda: scales.efa(df, columns, p.get('count'), p.get('rotation') or 'oblimin'),
        'pca': lambda: scales.pca(df, columns, p.get('count')),
        'cluster': lambda: scales.cluster(df, columns, p.get('count'), p.get('method') or 'kmeans'),
        'pls': lambda: pls.pls(df, p),
        'kappa': lambda: qualitative.agreement(df, value, group),
    }.get(name)
    if run is None:
        raise LabError(_('Мұндай талдау жоқ.', 'Такого анализа нет.'))
    return run()


def handle(request):
    import data
    import qualitative
    import report

    kind, p = request['kind'], request.get('params') or {}
    if kind == 'report':
        return {'file': report.report(p.get('project') or {}, p.get('results') or [], p.get('format'))}
    if kind == 'code':
        return qualitative.code(p.get('segments') or [], p.get('themes') or [], p.get('skipped') or 0)
    raw, suffix = base64.b64decode(request['file']), request['suffix']
    if suffix in data.TEXT_FORMATS and not (suffix == 'txt' and p.get('table')):
        text = data.read_text(raw, suffix)
        if kind == 'inspect':
            return data.text_profile(text)
        if kind == 'segments':
            return {'segments': qualitative.segments(text)}
        raise LabError(_('Бұл талдауға кесте керек (CSV, XLSX, SAV).', 'Для этого анализа нужна таблица (CSV, XLSX, SAV).'))
    df, labels, values = data.read(raw, suffix)
    if kind == 'inspect':
        return data.profile(df, labels, values)
    if kind == 'segments':
        return {'segments': qualitative.answers(df, p.get('column'))}
    if kind == 'transform':
        changed, log = data.transform(df, p.get('steps') or [])
        return {'file': data.to_csv(changed), 'log': log, 'profile': data.profile(changed, labels, values)}
    if kind == 'run':
        import usercode

        return usercode.execute(df, p.get('language'), p.get('code'), request.get('seconds') or 60)
    return analyse(p.get('analysis'), df, p)


def tidy(value):
    """numpy's numbers as plain ones; NaN and infinity have no place in JSON."""
    import math

    if isinstance(value, dict):
        return {str(k): tidy(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [tidy(v) for v in value]
    if hasattr(value, 'item') and not isinstance(value, str):
        value = value.item()
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def main():
    out = os.fdopen(os.dup(1), 'w', encoding='utf-8')
    os.dup2(2, 1)  # whatever libraries or the user's code print must not mix with the answer
    request = json.loads(sys.stdin.buffer.read())
    sys.stdin = open(os.devnull)
    common.set_lang(request.get('lang'))
    try:
        answer = {'ok': True, 'result': tidy(handle(request))}
    except LabError as error:
        answer = {'ok': False, 'message': str(error)}
    except MemoryError:
        answer = {'ok': False, 'message': _('Есепке жад жетпеді: деректі азайтыңыз.', 'Расчёту не хватило памяти: уменьшите объём данных.')}
    json.dump(answer, out, ensure_ascii=False)
    out.close()


if __name__ == '__main__':
    main()
