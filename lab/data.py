"""Reading a file, describing it and changing it at the user's request."""

import base64
import csv
import io
import re

import numpy as np
import pandas as pd
from pandas.api import types as kinds

from common import LabError, _, need, numeric, outliers

MAX_ROWS, MAX_COLUMNS = 200_000, 500
TEXT_FORMATS = ('txt', 'docx')


def decode(raw):
    if raw[:2] in (b'\xff\xfe', b'\xfe\xff'):
        return raw.decode('utf-16', 'replace')
    try:
        return raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        return raw.decode('cp1251', 'replace')


def read_csv(raw):
    text = decode(raw)
    sample = text[:20_000]
    try:
        separator = csv.Sniffer().sniff(sample, ',;\t|').delimiter
    except csv.Error:
        separator = max(',;\t|', key=sample.count)
    # «3,5» is a number in files from Russian and Kazakh Excel.
    comma = separator != ',' and len(re.findall(r'\d,\d', sample)) > len(re.findall(r'\d\.\d', sample))
    return pd.read_csv(
        io.StringIO(text), sep=separator, decimal=',' if comma else '.', skipinitialspace=True, nrows=MAX_ROWS + 1
    )


def read_labelled(raw, suffix):
    import os
    import tempfile

    import pyreadstat

    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, f'data.{suffix}')
        with open(path, 'wb') as file:
            file.write(raw)
        read = pyreadstat.read_dta if suffix == 'dta' else pyreadstat.read_por if suffix == 'por' else pyreadstat.read_sav
        df, meta = read(path)
    labels = {k: v for k, v in (meta.column_names_to_labels or {}).items() if v}
    values = {c: {_key(k): str(v) for k, v in d.items()} for c, d in (meta.variable_value_labels or {}).items()}
    return df, labels, values


def _key(value):
    return str(int(value)) if isinstance(value, float) and value.is_integer() else str(value)


def read(raw, suffix):
    """(table, variable labels, value labels)"""
    try:
        if suffix in ('sav', 'zsav', 'por', 'dta'):
            df, labels, values = read_labelled(raw, suffix)
        elif suffix == 'xlsx':
            df, labels, values = pd.read_excel(io.BytesIO(raw), engine='openpyxl', nrows=MAX_ROWS + 1), {}, {}
        else:
            df, labels, values = read_csv(raw), {}, {}
    except LabError:
        raise
    except Exception as error:
        raise LabError(
            _('Файл оқылмады. Форматын тексеріп, қайта сақтап көріңіз.', 'Файл не прочитался. Проверьте формат и сохраните его заново.')
        ) from error
    df = df.dropna(how='all').dropna(axis=1, how='all')
    if df.empty or len(df.columns) == 0:
        raise LabError(_('Файлда дерек жоқ.', 'В файле нет данных.'))
    if len(df) > MAX_ROWS or len(df.columns) > MAX_COLUMNS:
        raise LabError(
            _(
                f'Файл тым үлкен: ең көбі {MAX_ROWS} жол мен {MAX_COLUMNS} баған.',
                f'Файл слишком большой: максимум {MAX_ROWS} строк и {MAX_COLUMNS} столбцов.',
            )
        )
    names, seen = [], {}
    for column in df.columns:
        name = re.sub(r'\s+', ' ', str(column)).strip()[:120] or 'column'
        seen[name] = seen.get(name, 0) + 1
        names.append(name if seen[name] == 1 else f'{name} ({seen[name]})')
    df.columns = names
    for column in df.columns:
        if df[column].dtype == object or kinds.is_string_dtype(df[column]):
            df[column] = df[column].map(lambda v: v.strip() if isinstance(v, str) else v).replace('', np.nan)
            number = pd.to_numeric(df[column].astype('string').str.replace(',', '.', regex=False), errors='coerce')
            if df[column].notna().any() and number.notna().sum() == df[column].notna().sum():
                df[column] = number.astype(float)
    return df.reset_index(drop=True), labels, values


def read_text(raw, suffix):
    if suffix == 'docx':
        from docx import Document

        try:
            document = Document(io.BytesIO(raw))
        except Exception as error:
            raise LabError(_('Word файлы ашылмады.', 'Файл Word не открылся.')) from error
        lines = [p.text for p in document.paragraphs]
        lines += [cell.text for t in document.tables for row in t.rows for cell in row.cells]
        text = '\n'.join(lines)
    else:
        text = decode(raw)
    text = re.sub(r'\n{3,}', '\n\n', text.replace('\r\n', '\n')).strip()
    if not text:
        raise LabError(_('Файлда мәтін жоқ.', 'В файле нет текста.'))
    return text


# Headings of columns with names and addresses, whatever is written in them.
NAMES = re.compile(
    r"(т\.?\s?а\.?\s?ә\.?|ф\.?\s?и\.?\s?о\.?|аты|есімі?|тегі|аты[\s-]*жөні|имя|фамилия|отчество|мекен-?жайы?|адрес"
    r"|(first|last|full|sur)[\s_-]*name|name|address|fio)",
    re.IGNORECASE,
)


def personal(values):
    """Data that points at a person: never goes to AI and better not in the file at all."""
    sample = values.dropna().astype(str).head(200).str.replace(r'\.0$', '', regex=True)
    if sample.empty:
        return None
    for kind, pattern in (
        ('email', r'[^@\s]+@[^@\s]+\.\w+'),
        ('iin', r'\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[0-6]\d{5}'),
        ('phone', r'(\+?7|8)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}'),
    ):
        if sample.str.fullmatch(pattern).mean() > 0.5:
            return kind
    if not pd.api.types.is_numeric_dtype(values) and NAMES.fullmatch(str(values.name).strip()):
        return 'name'
    return None


def profile(df, labels, values):
    columns = []
    for name in df.columns:
        series = df[name]
        filled = series.dropna()
        unique = int(filled.nunique())
        item = {
            'name': name,
            'label': labels.get(name, ''),
            'missing': int(series.isna().sum()),
            'unique': unique,
            'personal': personal(series),
        }
        if kinds.is_bool_dtype(series):
            series = filled = filled.astype(int)
        if kinds.is_datetime64_any_dtype(series):
            item['type'] = 'date'
        elif kinds.is_numeric_dtype(series):
            # Codes of groups («1 — ер, 2 — әйел») stay usable both ways.
            whole = bool((filled % 1 == 0).all())
            item['type'] = 'numeric'
            item['grouping'] = unique <= 12 or (name in values and unique <= 30)
            item['scale'] = whole and 3 <= unique <= 11 and filled.min() >= 0 and filled.max() <= 11
            item['identifier'] = whole and unique == len(filled) and len(filled) > 20 and filled.is_monotonic_increasing
            item['min'], item['max'] = float(filled.min()), float(filled.max())
            item['mean'] = float(filled.mean())
            item['sd'] = float(filled.std()) if len(filled) > 1 else 0.0
            item['outliers'] = outliers(filled.astype(float))
        else:
            long = filled.astype(str).str.len().mean() > 40
            item['type'] = 'text' if long or unique > max(30, 0.5 * len(filled)) else 'categorical'
        if item['type'] == 'categorical' or item.get('grouping'):
            counts = filled.map(lambda v: _key(v)).value_counts().head(12)
            names = values.get(name, {})
            item['levels'] = [{'value': k[:80], 'label': names.get(k, '')[:80], 'count': int(n)} for k, n in counts.items()]
        columns.append(item)
    return {
        'kind': 'table',
        'rows': len(df),
        'duplicates': int(df.duplicated().sum()),
        'missingCells': int(df.isna().sum().sum()),
        'columns': columns,
        'preview': [['' if pd.isna(v) else _key(v)[:80] for v in row] for row in df.head(8).itertuples(index=False)],
    }


def text_profile(text):
    words = re.findall(r'\w+', text)
    return {'kind': 'text', 'characters': len(text), 'words': len(words), 'preview': text[:600]}


def transform(df, steps):
    """Returns the changed table and a line about each step. The source file is never changed."""
    df, log = df.copy(), []
    for step in steps:
        op, columns = step.get('op'), step.get('columns') or []
        need(df, columns)
        before = len(df)
        if op == 'duplicates':
            df = df.drop_duplicates()
            log.append(_(f'Қайталанған {before - len(df)} жол алынды.', f'Удалены повторы: {before - len(df)}.'))
        elif op == 'dropColumns':
            df = df.drop(columns=columns)
            if not len(df.columns):
                raise LabError(_('Кемінде бір баған қалуы керек.', 'Должен остаться хотя бы один столбец.'))
            log.append(_(f'Алынған бағандар: {", ".join(columns)}.', f'Удалены столбцы: {", ".join(columns)}.'))
        elif op == 'dropMissing':
            df = df.dropna(subset=columns or None)
            log.append(_(f'Бос мәні бар {before - len(df)} жол алынды.', f'Удалены строки с пропусками: {before - len(df)}.'))
        elif op in ('fillMean', 'fillMedian'):
            data = numeric(df, columns)
            for c in columns:
                value = data[c].mean() if op == 'fillMean' else data[c].median()
                log.append(
                    _(f'{c}: бос {int(data[c].isna().sum())} мән {value:.3g} санымен толтырылды.', f'{c}: {int(data[c].isna().sum())} пропусков заполнено числом {value:.3g}.')
                )
                df[c] = data[c].fillna(value)
        elif op == 'dropOutliers':
            data, keep = numeric(df, columns), pd.Series(True, index=df.index)
            for c in columns:
                q1, q3 = data[c].quantile([0.25, 0.75])
                keep &= data[c].isna() | data[c].between(q1 - 1.5 * (q3 - q1), q3 + 1.5 * (q3 - q1))
            df = df[keep]
            log.append(_(f'Шеткі мәні бар {before - len(df)} жол алынды (1,5 IQR).', f'Удалены строки с выбросами: {before - len(df)} (1,5 IQR).'))
        elif op == 'reverse':
            data = numeric(df, columns)
            for c in columns:
                low, high = data[c].min(), data[c].max()
                df[c] = low + high - data[c]
                log.append(_(f'{c}: шкаласы кері аударылды ({low:g}–{high:g}).', f'{c}: шкала перевёрнута ({low:g}–{high:g}).'))
        elif op in ('mean', 'sum'):
            name = str(step.get('name') or '').strip()[:60]
            if not name or not columns:
                raise LabError(_('Жаңа айнымалының атауын жазыңыз.', 'Напишите название новой переменной.'))
            data = numeric(df, columns)
            df[name] = data.mean(axis=1) if op == 'mean' else data.sum(axis=1, min_count=len(columns))
            log.append(f'{name} = {op}({", ".join(columns)})')
        elif op in ('standardize', 'log'):
            data = numeric(df, columns)
            for c in columns:
                if op == 'log' and (data[c] <= 0).any():
                    raise LabError(_(f'{c}: логарифм тек оң сандардан алынады.', f'{c}: логарифм берётся только от положительных чисел.'))
                name = ('ln_' if op == 'log' else 'z_') + c
                df[name] = np.log(data[c]) if op == 'log' else (data[c] - data[c].mean()) / data[c].std()
                log.append(f'{name} = {"ln" if op == "log" else "z"}({c})')
        else:
            raise LabError(_('Мұндай өңдеу жоқ.', 'Такой обработки нет.'))
        if df.empty:
            raise LabError(_('Бұл қадамнан кейін бірде-бір жол қалмады.', 'После этого шага не осталось ни одной строки.'))
    return df.reset_index(drop=True), log


def to_csv(df):
    return base64.b64encode(df.to_csv(index=False).encode('utf-8-sig')).decode()
