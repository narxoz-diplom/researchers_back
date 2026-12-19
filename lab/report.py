"""Word and Excel reports out of the saved results."""

import base64
import io
import re

from common import LabError, _

BAD = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f]')


def clean(value, limit=20_000):
    return BAD.sub('', str(value if value is not None else ''))[:limit]


def picture(item):
    raw = base64.b64decode(item.get('png') or '')
    return io.BytesIO(raw) if raw.startswith(b'\x89PNG') else None


def word(project, results):
    from docx import Document
    from docx.enum.section import WD_ORIENT
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Cm, Pt

    document = Document()
    style = document.styles['Normal']
    style.font.name, style.font.size = 'Times New Roman', Pt(12)
    style.element.rPr.rFonts.set(qn('w:eastAsia'), 'Times New Roman')
    section = document.sections[0]
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    for side in ('left_margin', 'right_margin', 'top_margin', 'bottom_margin'):
        setattr(section, side, Cm(2))

    def line(cell, edge, size):
        borders = cell._tc.get_or_add_tcPr().find(qn('w:tcBorders'))
        if borders is None:
            borders = OxmlElement('w:tcBorders')
            cell._tc.get_or_add_tcPr().append(borders)
        mark = OxmlElement(f'w:{edge}')
        for name, value in (('val', 'single'), ('sz', str(size)), ('color', '000000')):
            mark.set(qn(f'w:{name}'), value)
        borders.append(mark)

    document.add_heading(clean(project.get('title') or _('Деректерді талдау есебі', 'Отчёт об анализе данных'), 300), 0)
    if project.get('goal'):
        paragraph = document.add_paragraph()
        paragraph.add_run(_('Зерттеу мақсаты: ', 'Цель исследования: ')).bold = True
        paragraph.add_run(clean(project['goal']))
    document.add_paragraph(_('Есеп Researchers.kz Data Analysis Lab-та жасалды. ', 'Отчёт создан в Researchers.kz Data Analysis Lab. ') + clean(project.get('date')))
    number = figures = 0
    for result in results:
        wide = any(len(t['columns']) > 9 for t in result['tables'])
        if wide != (section.orientation == WD_ORIENT.LANDSCAPE):
            section = document.add_section()
            section.orientation = WD_ORIENT.LANDSCAPE if wide else WD_ORIENT.PORTRAIT
            section.page_width, section.page_height = (Cm(29.7), Cm(21)) if wide else (Cm(21), Cm(29.7))
        document.add_heading(clean(result['title'], 300), 1)
        paragraph = document.add_paragraph()
        paragraph.add_run(_('Әдіс. ', 'Метод. ')).bold = True
        size = f' n = {result["n"]}.' if result.get('n') else ''
        paragraph.add_run(clean(f'{result["method"]["name"]}. {result["method"]["why"]}{size}'))
        for text in result['summary']:
            document.add_paragraph(clean(text))
        for item in result['tables']:
            number += 1
            caption = document.add_paragraph()
            caption.paragraph_format.keep_with_next = True
            caption.add_run(_(f'{number}-кесте. ', f'Таблица {number}. ')).bold = True
            caption.add_run(clean(item['title'], 300)).italic = True
            rows = item['rows'][:300]
            grid = document.add_table(len(rows) + 1, len(item['columns']))
            for i, row in enumerate([item['columns'], *rows]):
                for j, value in enumerate(row[: len(item['columns'])]):
                    cell = grid.cell(i, j)
                    run = cell.paragraphs[0].add_run(clean(value, 1000))
                    run.font.size = Pt(10 if len(item['columns']) <= 8 else 8)
                    if i == 0:
                        line(cell, 'top', 8)
                        line(cell, 'bottom', 6)
                        run.bold = True
                    if i == len(rows):
                        line(cell, 'bottom', 8)
            if item.get('note'):
                note = document.add_paragraph().add_run(clean(item['note'], 1000))
                note.italic, note.font.size = True, Pt(10)
            document.add_paragraph()
        for item in result['charts']:
            image = picture(item)
            if image:
                figures += 1
                document.add_picture(image, width=Cm(13))
                document.add_paragraph().add_run(_(f'{figures}-сурет. ', f'Рисунок {figures}. ') + clean(item['title'], 300)).italic = True
        for title, lines in (
            (_('Алғышарттарды тексеру', 'Проверка предпосылок'), [f'{c["name"]}: {c["text"]}' for c in result['checks']]),
            (_('Түсіндірме (AI)', 'Интерпретация (ИИ)'), result.get('interpretation') or []),
            (_('Ұсыныстар', 'Рекомендации'), result['recommendations']),
        ):
            if lines:
                document.add_heading(title, 2)
                for text in lines:
                    document.add_paragraph(clean(text), style='List Bullet')
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


def excel(project, results):
    from openpyxl import Workbook
    from openpyxl.drawing.image import Image
    from openpyxl.styles import Alignment, Font, PatternFill

    book = Workbook()
    book.remove(book.active)
    bold, head = Font(bold=True), PatternFill('solid', fgColor='DBEAFE')
    used = set()

    def value(text):
        """Numbers as numbers."""
        text = clean(text, 5000)
        if re.fullmatch(r'-?\d*\.?\d+', text) and len(text) < 16:
            number = float(text)
            return int(number) if number.is_integer() and '.' not in text else number
        return text

    for index, result in enumerate(results, 1):
        name = re.sub(r'[\[\]:*?/\\]+\s*', ' ', f'{index}. {result["title"]}')[:31]
        while name in used:
            name = f'{name[:27]} {index}'
        used.add(name)
        sheet = book.create_sheet(name)
        sheet.append([clean(result['title'])])
        sheet['A1'].font = Font(bold=True, size=14)
        if index == 1 and project.get('title'):
            sheet.append([clean(project['title'], 1000)])
        sheet.append([clean(result['method']['name'])])
        for text in result['summary'] + (result.get('interpretation') or []):
            sheet.append([value(text)])
        for item in result['tables']:
            sheet.append([])
            sheet.append([clean(item['title'])])
            sheet.cell(sheet.max_row, 1).font = bold
            sheet.append([clean(c, 200) for c in item['columns']])
            for cell in sheet[sheet.max_row]:
                cell.font, cell.fill = bold, head
            for row in item['rows']:
                sheet.append([value(v) for v in row])
                for cell in sheet[sheet.max_row][1:]:
                    cell.alignment = Alignment(horizontal='right') if len(str(cell.value or '')) < 30 else Alignment(wrap_text=True)
            if item.get('note'):
                sheet.append([clean(item['note'])])
        sheet.append([])
        for check in result['checks']:
            sheet.append([value(f'{check["name"]}: {check["text"]}')])
        row = sheet.max_row + 2
        for item in result['charts']:
            image = picture(item)
            if image:
                drawn = Image(image)
                sheet.add_image(drawn, f'A{row}')
                row += int(drawn.height / 20) + 2
        for row_cells in sheet.iter_rows():
            for cell in row_cells:
                if cell.data_type == 'f':
                    cell.data_type = 's'  # the user's text must not turn into a formula
        sheet.column_dimensions['A'].width = 34
        for letter in 'BCDEFGHIJKL':
            sheet.column_dimensions[letter].width = 16
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def report(project, results, kind):
    if not results:
        raise LabError(_('Есепке салатын нәтиже жоқ.', 'Нет результатов для отчёта.'))
    raw = excel(project, results) if kind == 'xlsx' else word(project, results)
    return base64.b64encode(raw).decode()
