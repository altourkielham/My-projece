import io
from datetime import date

import pytest
from django.utils import timezone

from core import stats

from .conftest import pdf_bytes  # noqa: F401


@pytest.fixture
def data(api, doc_data, unit):
    m = api("manager")
    m.post("documents", doc_data("OFF-01", status="approved"), 201)
    m.post("documents", doc_data("OFF-01", doc_type="incoming"), 201)
    m.post("documents", doc_data("OFF-02", doc_type="study", status="approved", doc_date="2024-07-01"), 201)
    d = api("de1").post("documents", doc_data("DST-1", title="=1+1"), 201)
    s = api("de1").post("submissions", {"document": d["id"]}, 201)
    m.post(f"submissions/{s['id']}/approve", {"unit": str(unit("SEC").id)})


def test_dashboard_follows_scope(api, data):
    r = api("manager").get("dashboard")
    assert r["totals"]["total"] == 4 and r["totals"]["approved"] == 3 and r["submissions"]["approved"] == 1
    assert sum(x["value"] for x in r["daily"]) == 4 and len(r["daily"]) == 30
    assert sum(x["value"] for x in r["monthly"]) == 4 and len(r["monthly"]) == 12
    assert api("clerk1").get("dashboard")["totals"]["total"] == 2
    assert api("dm1").get("dashboard")["totals"]["total"] == 1
    assert api("dm2").get("dashboard")["totals"]["total"] == 0


def test_statistics_numbers(api, data, unit):
    m = api("manager")
    for period in ("daily", "weekly", "monthly", "yearly"):
        r = m.get("statistics", period=period, compare="1")
        assert r["totals"]["total"] == 4, period
        assert {x["key"]: x["total"] for x in r["by_type"]}["report"] == 2
        assert r["comparison"]["rows"][0] == {"label": "الإجمالي", "current": 4, "previous": 0, "change": 4, "percent": None}
        assert sum(x["value"] for x in r["series"]) == 4
    assert r["submissions"][0]["label"] == "مكتب معلومات الميادين" and r["submissions"][0]["approved"] == 1
    assert m.get("statistics", unit=str(unit("OFF-01").id))["totals"]["total"] == 2
    assert m.get("statistics", district=str(unit("DST-1").id))["totals"]["total"] == 1
    assert m.get("statistics", doc_type="study")["totals"]["total"] == 1
    r = m.get("statistics", period="custom", basis="doc", **{"from": "2024-06-01", "to": "2024-08-31"})
    assert r["totals"]["total"] == 1 and [x["value"] for x in r["series"]] == [0, 1, 0]
    r = m.get("statistics", period="custom", basis="doc", **{"from": "2024-07-01", "to": "2024-07-05"})
    assert [x["value"] for x in r["series"]] == [1, 0, 0, 0, 0]
    m.get("statistics", 400, period="custom")
    api("clerk1").get("statistics", 403, unit=str(unit("OFF-02").id))
    api("dm1").get("statistics", 403, district=str(unit("DST-2").id))


def test_period_ranges():
    r = stats.period_range
    assert r("weekly", date(2026, 12, 30)) == (date(2026, 12, 27), date(2027, 1, 2))  # الأحد – السبت
    assert r("monthly", date(2024, 2, 10)) == (date(2024, 2, 1), date(2024, 2, 29))
    assert stats.previous_range("monthly", date(2026, 3, 1), date(2026, 3, 31)) == (date(2026, 2, 1), date(2026, 2, 28))
    assert stats.previous_range("custom", date(2026, 1, 11), date(2026, 1, 20)) == (date(2026, 1, 1), date(2026, 1, 10))


@pytest.mark.parametrize("path", ["statistics/export", "documents/export"])
def test_exports_are_real_files_with_correct_content(api, data, path):
    import docx
    import openpyxl
    import pypdfium2
    m = api("manager")
    pdf = m.get(path, format_type="pdf").content
    text = "".join(p.get_textpage().get_text_bounded() for p in pypdfium2.PdfDocument(pdf))
    assert pdf.startswith(b"%PDF") and len(text) > 100
    wb = openpyxl.load_workbook(io.BytesIO(m.get(path, format_type="xlsx").content))
    values = [v for ws in wb for row in ws.iter_rows(values_only=True) for v in row if v is not None]
    assert all(ws.sheet_view.rightToLeft for ws in wb) and 4 in values
    d = docx.Document(io.BytesIO(m.get(path, format_type="docx").content))
    cells = [x.text for t in d.tables for r in t.rows for x in r.cells]
    assert "4" in cells and d.tables[-1]._tbl.tblPr.xpath("w:bidiVisual")
    if path.startswith("documents"):
        cell = next(x for ws in wb for row in ws.iter_rows() for x in row if x.value == "=1+1")
        assert cell.data_type == "s"  # لا تُنفذ كمعادلة
    m.get(path, 400, format_type="exe")
    api("clerk1").get(path, 403)


def test_document_card_print(api, doc_data):
    doc = api("head1").post("documents", doc_data("OFF-01"), 201)
    assert api("head1").get(f"documents/{doc['id']}/print").content.startswith(b"%PDF")
    api("clerk1").get(f"documents/{doc['id']}/print", 403)
    assert timezone.localdate()
