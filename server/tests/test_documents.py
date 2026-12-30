import io

import pytest
from django.utils import timezone

from core.management.commands.worker import cleanup, run_ocr
from core.models import Attachment, Document

from .conftest import pdf_bytes, png_bytes


def office_files():
    import docx
    import openpyxl
    d = docx.Document()
    d.add_paragraph("محضر اجتماع اللجنة الإدارية")
    a = io.BytesIO()
    d.save(a)
    wb = openpyxl.Workbook()
    wb.active["A1"] = "جدول المستودع"
    b = io.BytesIO()
    wb.save(b)
    return a.getvalue(), b.getvalue()


def test_create_numbering_and_auto_reference(api, doc_data):
    a, year = api("clerk1"), timezone.localdate().year
    one = a.post("documents", doc_data("OFF-01"), 201)
    two = a.post("documents", doc_data("OFF-01"), 201)
    other = a.post("documents", doc_data("OFF-01", doc_type="incoming"), 201)
    assert (one["serial"], two["serial"], other["serial"]) == (1, 2, 1)
    assert one["ref_number"] == f"OFF-01/REP/{year}/00001"
    assert one["created_by"] == "اسم clerk1" and one["status"] == "under_review"


def test_duplicate_reference_blocked_across_spellings(api, doc_data):
    a = api("clerk1")
    first = a.post("documents", doc_data("OFF-01", ref_number="١٢ / ٢٠٢٦"), 201)
    r = a.post("documents", doc_data("OFF-01", ref_number="12/2026"), 409)
    assert r["code"] == "duplicate_ref" and r["document_id"] == first["id"]
    api("clerk2").post("documents", doc_data("OFF-02", ref_number="12/2026"), 201)  # مكتب آخر مستقل


def test_retry_after_network_loss_does_not_duplicate(api, doc_data):
    data = doc_data("OFF-01", id="7f6a2b1e-0000-4000-8000-000000000001", ref_number="R-1")
    a = api("clerk1").post("documents", data, 201)
    b = api("clerk1").post("documents", data, 201)
    assert a["id"] == b["id"] and Document.objects.count() == 1


def test_attachments_all_types_preview_download_print(api, doc_data):
    docx, xlsx = office_files()
    a = api("head1")
    samples = {"تقرير.pdf": pdf_bytes(), "محضر.docx": docx, "جدول.xlsx": xlsx, "صورة.png": png_bytes()}
    ids = []
    for name, content in samples.items():
        up = a.upload(name, content)
        page = a.get(f"attachments/{up['id']}/pages/1")  # معاينة قبل الحفظ
        assert page["Content-Type"] == "image/jpeg" and page.content[:2] == b"\xff\xd8"
        assert a.get(f"attachments/{up['id']}/pages")["pages"] == 1
        ids.append(up["id"])
    doc = a.post("documents", doc_data("OFF-01", attachments=ids), 201)
    assert len(doc["attachments"]) == 4
    for att in doc["attachments"]:
        assert a.get(f"attachments/{att['id']}/download").content == samples[att["name"]]  # الأصل كما رُفع
        assert a.get(f"attachments/{att['id']}/print").content.startswith(b"%PDF")
    # الموظف يعاين ولا ينزّل ولا يطبع
    first = doc["attachments"][0]["id"]
    api("clerk1").get(f"attachments/{first}/pages/1")
    api("clerk1").get(f"attachments/{first}/download", 403)
    api("clerk1").get(f"attachments/{first}/print", 403)
    a.get(f"attachments/{first}/pages/99", 400)


@pytest.mark.parametrize("name,content", [
    ("virus.exe", b"MZ123"), ("fake.pdf", b"MZ not a pdf"), ("fake.docx", b"PK\x03\x04junk"), ("empty.pdf", b""),
    ("fake.png", b"\x89PNG broken"), ("noext", b"abc"), ("old.doc", b"text")])
def test_bad_files_rejected(api, name, content):
    api("clerk1").upload(name, content, 400)
    assert Attachment.objects.count() == 0


def test_upload_size_limit(api, settings):
    settings.MAX_UPLOAD_MB = 0
    api("clerk1").upload("a.pdf", pdf_bytes(), 400)
    assert not list(settings.MEDIA_ROOT.rglob("*.pdf"))


def test_versions_keep_originals(api, doc_data):
    a = api("clerk1")
    f1, f2 = a.upload("v1.pdf", pdf_bytes("أول")), a.upload("v2.pdf", pdf_bytes("ثان"))
    doc = a.post("documents", doc_data("OFF-01", status="draft", title="قديم", attachments=[f1["id"]]), 201)
    new = a.patch(f"documents/{doc['id']}", {"title": "جديد", "attachments": [f2["id"]], "base_version": 1, "reason": "تصحيح"})
    assert new["version"] == 2 and [x["id"] for x in new["attachments"]] == [f2["id"]]
    v1 = a.get(f"documents/{doc['id']}/versions/1")
    assert v1["data"]["title"] == "قديم" and [x["id"] for x in v1["attachments"]] == [f1["id"]]
    a.get(f"attachments/{f1['id']}/pages/1")
    a.patch(f"documents/{doc['id']}", {"title": "تعارض", "base_version": 1}, 409)
    assert a.patch(f"documents/{doc['id']}", {"title": "جديد", "base_version": 2})["version"] == 2  # لا تغيير = لا إصدار
    a.delete(f"attachments/{f1['id']}", 403)


def test_internal_review_workflow(api, doc_data):
    clerk, head = api("clerk1"), api("head1")
    doc = clerk.post("documents", doc_data("OFF-01", status="draft"), 201)
    path = f"documents/{doc['id']}"
    clerk.post(f"{path}/submit")
    assert head.get("notifications")["items"][0]["link_id"] == doc["id"]
    clerk.post(f"{path}/approve", expect=403)
    head.post(f"{path}/return", {"note": ""}, 400)
    assert head.post(f"{path}/return", {"note": "أكمل الملخص"})["status_note"] == "أكمل الملخص"
    clerk.patch(path, {"summary": "مكتمل", "base_version": 1})
    clerk.post(f"{path}/submit")
    assert head.post(f"{path}/approve")["status"] == "approved"
    clerk.patch(path, {"title": "تعديل بعد الاعتماد", "base_version": 2}, 403)
    clerk.post(f"{path}/delete", {"note": "سبب مفصل للحذف"}, 403)
    head.post(f"{path}/delete", {"note": "سبب مفصل للحذف"}, 403)
    head.post(f"{path}/archive", expect=403)
    clerk.post("documents", doc_data("OFF-01", status="approved"), 403)


def test_archive_classification_and_documented_delete(api, doc_data, unit):
    m = api("manager")
    doc = m.post("documents", doc_data("OFF-03", status="approved", doc_date="2010-05-01"), 201)
    path = f"documents/{doc['id']}"
    assert m.post(f"{path}/archive")["is_archived"]
    r = m.get("archive")
    assert r["years"] == [{"key": "2010", "label": "2010", "count": 1}] and r["units"][0]["key"] == str(unit("OFF-03").id)
    assert r["retention_due"] == 1 and m.get("documents", retention="1")["total"] == 1
    m.post(f"{path}/delete", {"note": "قصير"}, 400)
    m.post(f"{path}/delete", {"note": "قرار إداري رقم 5 بالإتلاف"})
    m.get(path, 404)
    row = Document.objects.get(pk=doc["id"])  # حذف إداري: السجل محفوظ في القاعدة
    assert row.is_deleted and row.deleted_reason and row.versions.count() == 1


def test_search_filters(api, doc_data):
    a = api("clerk1")
    a.post("documents", doc_data("OFF-01", title="دراسة إنشاء المستودع", doc_type="study", issuer="مديرية الخدمات",
                                 ref_number="55/أ", doc_date="2025-03-01", received_date="2025-03-05"), 201)
    a.post("documents", doc_data("OFF-01", title="تقرير الصيانة"), 201)

    def n(**kw):
        return a.get("documents", **kw)["total"]
    assert n(q="انشاء مستودع") == 1       # دون همزات
    assert n(q="٥٥/ا") == 1 and n(ref="55 / أ") == 1
    assert n(doc_type="study") == 1 and n(year="٢٠٢٥") == 1 and n(issuer="مديريه") == 1
    assert n(date_from="2025-02-01", date_to="2025-03-31") == 1 and n(received_from="2025-03-06") == 0
    assert n(status="under_review") == 2 and n(q="غير موجود") == 0


def test_ocr_and_search_in_files(api, doc_data):
    a = api("clerk1")
    docx, xlsx = office_files()
    img = png_bytes("white", "WAREHOUSE 2026", (900, 200))
    ids = [a.upload("ص.pdf", pdf_bytes("كشف المركبات السنوي"))["id"], a.upload("م.docx", docx)["id"],
           a.upload("ج.xlsx", xlsx)["id"], a.upload("s.png", img)["id"]]
    doc = a.post("documents", doc_data("OFF-01", attachments=ids), 201)
    run_ocr()
    for word in ("المركبات", "اللجنه", "المستودع", "warehouse"):
        assert a.get("documents", q=word)["total"] == 1, word
    assert a.get("documents", q="المركبات", in_files="0")["total"] == 0
    assert api("clerk2").get("documents", q="المركبات")["total"] == 0
    r = a.patch(f"attachments/{ids[3]}", {"text": "نص صححه الموظف"})
    assert r["ocr_status"] == "reviewed"
    run_ocr()
    assert a.get(f"attachments/{ids[3]}")["text"] == "نص صححه الموظف"
    assert a.get(f"documents/{doc['id']}")["version"] == 1


def test_abandoned_uploads_are_cleaned(api, settings, django_capture_on_commit_callbacks):
    up = api("clerk1").upload("a.pdf", pdf_bytes())
    cleanup()
    assert Attachment.objects.count() == 1
    Attachment.objects.filter(pk=up["id"]).update(uploaded_at="2020-01-01T00:00Z")
    with django_capture_on_commit_callbacks(execute=True):
        cleanup()
    assert Attachment.objects.count() == 0 and not list(settings.MEDIA_ROOT.rglob("*.pdf"))
