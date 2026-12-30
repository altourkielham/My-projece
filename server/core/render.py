"""تحويل تقرير منظم إلى PDF أو Excel أو Word بتنسيق عربي من اليمين إلى اليسار."""
import io
import re
from dataclasses import dataclass, field

from django.conf import settings
from django.template.loader import render_to_string

from .settings_store import get_setting

FORMATS = {
    "pdf": "application/pdf",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


@dataclass
class Table:
    title: str
    headers: list
    rows: list


@dataclass
class Report:
    title: str
    meta: list = field(default_factory=list)   # أزواج (العنوان، القيمة)
    tables: list = field(default_factory=list)
    landscape: bool = False


def render(report, fmt):
    return {"pdf": _pdf, "xlsx": _xlsx, "docx": _docx}[fmt](report)


def _font(weight):
    return (settings.FONTS_DIR / f"Cairo-{weight}.ttf").as_uri()


def _pdf(report):
    from weasyprint import HTML
    from weasyprint.urls import URLFetcher

    class LocalFontsOnly(URLFetcher):
        """لا يُحمَّل أي مورد خارجي أو محلي سوى الخط المضمن."""

        def fetch(self, url, headers=None):
            if url not in (_font("Regular"), _font("Bold")):
                raise ValueError("مورد غير مسموح")
            return super().fetch(url, headers)

    html = render_to_string("report.html", {
        "r": report, "regular": _font("Regular"), "bold": _font("Bold"),
        "org": get_setting("organization"), "system": get_setting("system_name")})
    return HTML(string=html, url_fetcher=LocalFontsOnly(allowed_protocols=["file"])).write_pdf()


def _xlsx(report):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter
    wb = Workbook()
    wb.remove(wb.active)
    thin = Border(*[Side(style="thin", color="B8C4CE")] * 4)
    center = Alignment(horizontal="right", vertical="center", wrap_text=True, readingOrder=2)

    def put(ws, r, col, value, **style):
        cell = ws.cell(r, col)
        if isinstance(value, (int, float)):
            cell.value = value
        else:
            cell.value = str(value)
            cell.data_type = "s"  # نص صريح: لا يُفسَّر «=...» معادلةً
        cell.alignment = center
        for k, v in style.items():
            setattr(cell, k, v)
        return cell

    used = set()
    tables = report.tables or [Table(report.title, [], [])]
    for i, t in enumerate(tables):
        base = re.sub(r"[\[\]:*?/\\]", " ", t.title)[:28] or "ورقة"
        name = base if base not in used else f"{base[:25]} {i + 1}"
        used.add(name)
        ws = wb.create_sheet(name)
        ws.sheet_view.rightToLeft = True
        width = max(len(t.headers), 2)
        put(ws, 1, 1, report.title, font=Font(bold=True, size=15, color="12405A"))
        ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=width)
        row = 2
        for k, v in [("الجهة المصدرة", get_setting("organization")), *report.meta]:
            put(ws, row, 1, k, font=Font(bold=True))
            put(ws, row, 2, v)
            row += 1
        row += 1
        head = row
        for col, h in enumerate(t.headers, 1):
            put(ws, row, col, h, font=Font(bold=True, color="FFFFFF"), fill=PatternFill("solid", fgColor="1B5E7B"), border=thin)
        for values in t.rows:
            row += 1
            for col, v in enumerate(values, 1):
                put(ws, row, col, v, border=thin)
        for col in range(1, width + 1):
            texts = [str(r[col - 1]) for r in [t.headers, *t.rows] if len(r) >= col]
            ws.column_dimensions[get_column_letter(col)].width = min(max([14, *(len(x) + 4 for x in texts)]), 45)
        if t.headers:
            ws.freeze_panes = ws.cell(head + 1, 1)
            ws.print_title_rows = f"{head}:{head}"
        ws.page_setup.orientation = "landscape" if report.landscape else "portrait"
        ws.page_setup.paperSize = 9
        ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
        ws.sheet_properties.pageSetUpPr.fitToPage = True
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def _docx(report):
    import docx
    from docx.enum.section import WD_ORIENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor
    d = docx.Document()
    sec = d.sections[0]
    sec.page_width, sec.page_height = docx.shared.Cm(21), docx.shared.Cm(29.7)
    if report.landscape:
        sec.orientation = WD_ORIENT.LANDSCAPE
        sec.page_width, sec.page_height = sec.page_height, sec.page_width

    def flag(parent, tag, **attrs):
        el = OxmlElement(tag)
        for k, v in attrs.items():
            el.set(qn(k.replace("_", ":")), v)
        parent.append(el)

    def text(p, value, bold=False, size=11, color=None, align=None, space=3):
        ppr = p._p.get_or_add_pPr()
        flag(ppr, "w:bidi")
        # في فقرة bidi تعني «يسار» بداية السطر أي اليمين
        p.alignment = align if align is not None else WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.space_before = p.paragraph_format.space_after = Pt(space)
        run = p.add_run(str(value))
        rpr = run._r.get_or_add_rPr()
        run.font.name = "Arial"
        run.font.size = Pt(size)
        run.font.bold = bold
        if color:
            run.font.color.rgb = RGBColor.from_string(color)
        flag(rpr, "w:szCs", w_val=str(size * 2))
        if bold:
            flag(rpr, "w:bCs")
        flag(rpr, "w:rtl")

    def table(headers, rows):
        t = d.add_table(rows=0, cols=len(headers or rows[0]))
        t.style = "Table Grid"
        flag(t._tbl.tblPr, "w:bidiVisual")
        for i, values in enumerate([headers, *rows] if headers else rows):
            cells = t.add_row().cells
            for cell, v in zip(cells, values):
                head = bool(headers) and i == 0
                text(cell.paragraphs[0], v, bold=head, size=10, color="FFFFFF" if head else None)
                if head:
                    flag(cell._tc.get_or_add_tcPr(), "w:shd", w_val="clear", w_color="auto", w_fill="1B5E7B")
        if headers:
            flag(t.rows[0]._tr.get_or_add_trPr(), "w:tblHeader")

    text(d.add_paragraph(), get_setting("organization"), size=11, color="5A6B78", align=WD_ALIGN_PARAGRAPH.CENTER)
    text(d.add_paragraph(), report.title, bold=True, size=17, color="12405A", align=WD_ALIGN_PARAGRAPH.CENTER)
    if report.meta:
        table([], [[k, v] for k, v in report.meta])
    for t in report.tables:
        text(d.add_paragraph(), t.title, bold=True, size=13, color="1B5E7B", space=9)
        if t.rows:
            table(t.headers, t.rows)
        else:
            text(d.add_paragraph(), "لا توجد بيانات")
    out = io.BytesIO()
    d.save(out)
    return out.getvalue()
