import pytest

from core.models import Attachment, Document, Submission

from .conftest import pdf_bytes


@pytest.fixture
def sent(api, doc_data):
    a = api("de1")
    att = a.upload("كتاب.pdf", pdf_bytes("كتاب الناحية"))
    doc = a.post("documents", doc_data("DST-1", ref_number="7/2026", title="كتاب الناحية", notes="ملاحظة داخلية سرية",
                                       attachments=[att["id"]]), 201)
    return doc, a.post("submissions", {"document": doc["id"], "cover_note": "للاطلاع"}, 201)


def test_full_cycle_return_then_approve(api, sent, unit):
    doc, sub = sent
    path, r = f"submissions/{sub['id']}", api("records")
    assert sub["status"] == "sent" and sub["number"].startswith("TX-DST-1-")
    assert api("dm1").get("submissions", status="sent")["total"] == 1
    # صندوق الوارد: يسجل الوصول
    assert r.get("dashboard")["submissions"]["new"] == 1
    inbox = r.get("submissions")["items"]
    assert [x["status"] for x in inbox] == ["arrived"]
    assert "ملاحظة داخلية سرية" not in str(r.get(path))
    assert r.get(path)["source_document_id"] is None
    r.get(f"documents/{doc['id']}", 404)  # الأصل يبقى خاصاً بالناحية
    file_id = r.get(path)["files"][0]["id"]
    r.get(f"submission-files/{file_id}/pages/1")
    r.get(f"submission-files/{file_id}/download")
    r.post(f"{path}/start")
    r.post(f"{path}/return", {"note": ""}, 400)
    r.post(f"{path}/return", {"note": "أضف الملخص"})
    mine = api("de1").get(path)
    assert mine["status"] == "returned" and mine["decision_note"] == "أضف الملخص"
    assert [e["action"] for e in mine["events"]] == ["created", "sent", "arrived", "start", "return"]
    assert all(e["user"] and e["at"] for e in mine["events"])
    assert any(n["link_id"] == sub["id"] for n in api("de1").get("notifications")["items"])
    # استكمال وإعادة إرسال
    api("dm1").patch(f"documents/{doc['id']}", {"summary": "ملخص كامل", "base_version": 1})
    again = api("de1").post("submissions", {"document": doc["id"]}, 201)
    assert again["revision"] == 2 and again["number"] != sub["number"]
    path2 = f"submissions/{again['id']}"
    r.post(f"{path2}/approve", {}, 400)  # يلزم تحديد السجل
    r.post(f"{path2}/approve", {"unit": str(unit("DST-2").id)}, 400)
    done = r.post(f"{path2}/approve", {"unit": str(unit("OFF-04").id)})
    copy = r.get(f"documents/{done['section_document_id']}")
    assert copy["id"] != doc["id"] and copy["unit"]["code"] == "OFF-04" and copy["status"] == "approved"
    assert copy["origin"] == "مكتب معلومات الميادين" and copy["summary"] == "ملخص كامل" and copy["notes"] == ""
    assert api("dm1").get(f"documents/{doc['id']}")["exchange_status"] == "approved"
    api("dm1").get(f"documents/{copy['id']}", 404)
    assert "مكتب 04" in api("de1").get(path2)["section_ref"]


def approve(api, sub, unit, code="SEC"):
    return api("records").post(f"submissions/{sub['id']}/approve", {"unit": str(unit(code).id)})


def test_approved_copy_is_independent_and_update_becomes_version(api, sent, unit):
    doc, sub = sent
    copy_id = approve(api, sub, unit)["section_document_id"]
    a1 = Attachment.objects.get(document_id=doc["id"])
    a2 = Attachment.objects.get(document_id=copy_id)
    assert a1.path != a2.path and a1.sha256 == a2.sha256
    api("dm1").patch(f"documents/{doc['id']}", {"title": "عنوان معدل", "base_version": 1})
    assert api("records").get(f"documents/{copy_id}")["title"] == "كتاب الناحية"
    update = api("dm1").post("submissions", {"document": doc["id"]}, 201)
    assert api("records").get(f"submissions/{update['id']}")["previous_ref"]
    assert api("records").get(f"documents/{copy_id}")["version"] == 1  # لا تغيير قبل القرار
    r = api("records").post(f"submissions/{update['id']}/approve")
    assert r["section_document_id"] == copy_id
    copy = api("records").get(f"documents/{copy_id}")
    assert copy["version"] == 2 and copy["title"] == "عنوان معدل"
    assert api("records").get(f"documents/{copy_id}/versions/1")["data"]["title"] == "كتاب الناحية"
    assert Document.objects.filter(origin_unit__isnull=False).count() == 1


def test_older_revision_cannot_overwrite_newer(api, sent, unit):
    doc, sub = sent
    api("dm1").patch(f"documents/{doc['id']}", {"title": "أحدث", "base_version": 1})
    newer = api("dm1").post("submissions", {"document": doc["id"]}, 201)
    approve(api, newer, unit)
    r = api("records").post(f"submissions/{sub['id']}/approve", {"unit": str(unit("SEC").id)}, 409)
    assert r["code"] == "newer_approved"


def test_reject_and_no_second_decision(api, sent):
    _, sub = sent
    path = f"submissions/{sub['id']}"
    api("records").post(f"{path}/reject", {"note": "خارج الاختصاص"})
    for action in ("approve", "return", "reject", "start"):
        api("manager").post(f"{path}/{action}", {"note": "محاولة ثانية"}, 409)
    assert api("de1").get(path)["decision_note"] == "خارج الاختصاص"


def test_duplicate_send_blocked_and_draft_flow(api, sent, doc_data):
    doc, _ = sent
    assert api("de1").post("submissions", {"document": doc["id"]}, 409)["code"] == "already_sent"
    d = api("de1").post("documents", doc_data("DST-1", status="draft"), 201)
    api("de1").post("submissions", {"document": d["id"]}, 409)
    api("de1").post(f"documents/{d['id']}/submit")
    s = api("de1").post("submissions", {"document": d["id"], "send": False}, 201)
    assert s["status"] == "draft"
    assert api("records").get("submissions")["total"] == 1  # المسودة لا تظهر للقسم
    api("records").get(f"submissions/{s['id']}", 404)
    assert api("de1").post(f"submissions/{s['id']}/send")["status"] == "sent"


def test_submission_isolation_and_permissions(api, sent, doc_data):
    doc, sub = sent
    path, fid = f"submissions/{sub['id']}", Submission.objects.get(pk=sub["id"]).files.get().id
    assert api("dm2").get("submissions")["total"] == 0
    api("dm2").get(path, 404)
    api("dm2").post(f"{path}/comment", {"note": "تطفل"}, 404)
    api("dm2").get(f"submission-files/{fid}/pages/1", 404)
    api("dm2").post("submissions", {"document": doc["id"]}, 403)
    for who in ("clerk1", "head1", "admin"):
        api(who).get("submissions", 403)
        api(who).get(f"submission-files/{fid}/download", 403)
    api("dm1").post(f"{path}/approve", {"note": "موافقة ذاتية"}, 403)
    api("reader1").get(path)
    api("reader1").post(f"{path}/comment", {"note": "رسالة"}, 403)
    api("reader1").post("submissions", {"document": doc["id"]}, 403)
    api("de1").get(f"submission-files/{fid}/download", 403)
    office = api("clerk1").post("documents", doc_data("OFF-01"), 201)
    api("manager").post("submissions", {"document": office["id"]}, 403)


def test_messages_both_ways(api, sent):
    _, sub = sent
    path = f"submissions/{sub['id']}"
    api("records").post(f"{path}/comment", {"note": "متى يصل الملحق؟"})
    r = api("de1").post(f"{path}/comment", {"note": "غداً"})
    assert [(e["side"], e["note"]) for e in r["events"] if e["action"] == "comment"] == [
        ("section", "متى يصل الملحق؟"), ("district", "غداً")]


def test_same_reference_from_two_districts(api, sent, unit, doc_data):
    _, sub = sent
    d2 = api("de2").post("documents", doc_data("DST-2", ref_number="7/2026"), 201)
    s2 = api("de2").post("submissions", {"document": d2["id"]}, 201)
    approve(api, sub, unit), approve(api, s2, unit)
    assert Document.objects.filter(ref_norm="7/2026", unit=unit("SEC")).count() == 2
