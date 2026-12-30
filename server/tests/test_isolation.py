"""عزل البيانات: عبر الواجهة البرمجية، ثم مباشرة على قاعدة البيانات بحساب التطبيق."""
import pytest
from django.db import DatabaseError, connection, transaction

from core.access import Access, EMPTY_SCOPE, apply_db_scope
from core.models import AuditLog, Document, UnitGrant, User

from .conftest import as_app, as_owner, pdf_bytes


@pytest.fixture
def world(api, doc_data):
    pdf = pdf_bytes()
    out = {}
    for user, code in (("clerk1", "OFF-01"), ("clerk2", "OFF-02"), ("de1", "DST-1"), ("de2", "DST-2")):
        att = api(user).upload("ملف.pdf", pdf)
        out[code] = api(user).post("documents", doc_data(code, title=f"وثيقة {code}", attachments=[att["id"]]), 201)
    return out


ALL = ["OFF-01", "OFF-02", "DST-1", "DST-2"]
VISIBLE = {"clerk1": ["OFF-01"], "clerk2": ["OFF-02"], "head1": ["OFF-01"], "de1": ["DST-1"], "reader1": ["DST-1"],
           "dm2": ["DST-2"], "manager": ["OFF-01", "OFF-02"], "records": ["OFF-01", "OFF-02"], "admin": []}


@pytest.mark.parametrize("who", VISIBLE)
def test_api_isolation(api, world, unit, who):
    a, mine = api(who), VISIBLE[who]
    assert {d["unit"]["code"] for d in a.get("documents")["items"]} == set(mine)
    assert {d["unit"]["code"] for d in a.get("documents", q="وثيقة")["items"]} == set(mine)
    if who != "admin":
        assert a.get("dashboard")["totals"]["total"] == len(mine)
    for code in ALL:
        doc, ok = world[code], code in mine
        att = doc["attachments"][0]["id"]
        a.get(f"documents/{doc['id']}", 200 if ok else 404)
        a.get(f"documents/{doc['id']}/versions/1", 200 if ok else 404)
        a.get(f"attachments/{att}", 200 if ok else 404)
        a.get(f"attachments/{att}/pages/1", 200 if ok else 404)
        if not ok:
            a.get(f"attachments/{att}/download", 404)
            a.get(f"attachments/{att}/print", 404)
            a.get(f"documents/{doc['id']}/print", 404)
            a.patch(f"documents/{doc['id']}", {"title": "اختراق", "base_version": 1}, 404)
            for action in ("approve", "archive", "delete", "send"):
                a.post(f"documents/{doc['id']}/{action}", {"note": "محاولة غير مصرح بها"}, 404)
            a.get("documents", 403, unit=str(unit(code).id))
            a.get("registers", 403, unit=str(unit(code).id))


def test_cannot_create_in_foreign_unit(api, doc_data):
    for who, code in (("clerk1", "OFF-02"), ("clerk1", "SEC"), ("de1", "DST-2"), ("de1", "OFF-01"), ("manager", "DST-1"),
                      ("reader1", "DST-1"), ("admin", "OFF-01")):
        api(who).post("documents", doc_data(code), 403)


def test_cannot_steal_attachment(api, world, doc_data):
    foreign = world["OFF-02"]["attachments"][0]["id"]
    api("clerk1").post("documents", doc_data("OFF-01", ref_number="S-1", attachments=[foreign]), 400)
    staged = api("clerk2").upload("خاص.pdf", pdf_bytes("خاص"))["id"]
    api("clerk1").get(f"attachments/{staged}", 404)
    api("clerk1").post("documents", doc_data("OFF-01", ref_number="S-2", attachments=[staged]), 400)


def test_grant_opens_exactly_one_office(api, world, unit, doc_data):
    uid = User.objects.get(username="clerk1").id
    api("manager").patch(f"users/{uid}", {"grants": [{"unit": str(unit("OFF-02").id), "perms": ["view"]}]})
    a = api("clerk1")
    assert {d["unit"]["code"] for d in a.get("documents")["items"]} == {"OFF-01", "OFF-02"}
    a.post("documents", doc_data("OFF-02"), 403)
    a.patch(f"documents/{world['OFF-02']['id']}", {"title": "س", "base_version": 1}, 403)
    # لا يستطيع مسؤول المكتب منح وصول، ولا يجوز المنح بين القسم والنواحي
    api("head1").patch(f"users/{uid}", {"grants": []}, 403)
    api("manager").patch(f"users/{uid}", {"grants": [{"unit": str(unit("DST-1").id), "perms": ["view"]}]}, 403)
    api("manager").patch(f"users/{uid}", {"grants": []})
    a.get(f"documents/{world['OFF-02']['id']}", 404)


def test_duplicate_file_warning_does_not_leak(api, world):
    assert api("de2").upload("نسخة.pdf", pdf_bytes("آخر"))["duplicates"] == []
    r = api("clerk1").upload("نسخة.pdf", open_original(world["OFF-01"]))
    assert [d["document_id"] for d in r["duplicates"]] == [world["OFF-01"]["id"]]


def open_original(doc):
    from core import files
    from core.models import Attachment
    return files.full_path(Attachment.objects.get(pk=doc["attachments"][0]["id"]).path).read_bytes()


# ---------- على مستوى قاعدة البيانات مباشرة ----------
@pytest.fixture
def raw():
    """تنفيذ SQL مباشر بحساب التطبيق وبنطاق مستخدم محدد."""
    def run(scope, sql, *params):
        as_app()
        try:
            with transaction.atomic():
                apply_db_scope(scope)
                with connection.cursor() as cur:
                    cur.execute(sql, params)
                    return cur.fetchall() if cur.description else cur.rowcount
        finally:
            as_owner()
    return run


TABLES = ["core_document", "core_documentversion", "core_attachment", "core_submission", "core_submissionfile",
          "core_submissionevent", "core_auditlog", "core_notification"]


@pytest.mark.parametrize("table", TABLES)
def test_db_without_scope_shows_nothing(api, world, raw, table):
    api("records")  # مستخدم من القسم يتلقى التنبيه
    api("de1").post("submissions", {"document": world["DST-1"]["id"]}, 201)
    with connection.cursor() as cur:
        cur.execute(f"SELECT count(*) FROM {table}")
        assert cur.fetchone()[0] > 0  # المالك يرى الصفوف
    assert raw(EMPTY_SCOPE, f"SELECT count(*) FROM {table}")[0][0] == 0


def test_db_rls_blocks_direct_sql(api, world, raw, unit):
    scope = Access(User.objects.get(username="de1")).db_scope()
    assert raw(scope, "SELECT DISTINCT unit_id FROM core_document") == [(unit("DST-1").id,)]
    assert raw(scope, "SELECT count(*) FROM core_attachment")[0][0] == 1
    assert raw(scope, "UPDATE core_document SET title = 'x' WHERE unit_id = %s", unit("DST-2").id) == 0
    with pytest.raises(DatabaseError):  # نقل وثيقة إلى جهة أخرى
        raw(scope, "UPDATE core_document SET unit_id = %s", unit("DST-2").id)
    with pytest.raises(DatabaseError):  # لا حق حذف للتطبيق إطلاقاً
        raw(scope, "DELETE FROM core_document")
    reader = Access(User.objects.get_or_create(username="reader1", defaults=dict(
        full_name="قارئ", role="district_reader", unit=unit("DST-1")))[0]).db_scope()
    assert raw(reader, "UPDATE core_document SET title = 'x'") == 0


def test_db_blocks_cross_realm_grant(api, unit):
    api("de1"), api("clerk1")
    for user, code in (("de1", "OFF-01"), ("clerk1", "DST-1")):
        with pytest.raises(DatabaseError), transaction.atomic():
            UnitGrant.objects.create(user=User.objects.get(username=user), unit=unit(code), perms=["view"])


def test_audit_and_versions_cannot_be_altered(api, world, raw):
    assert AuditLog.objects.exists()
    for sql in ("UPDATE core_auditlog SET label = ''", "DELETE FROM core_auditlog", "DELETE FROM core_documentversion",
                "UPDATE core_documentversion SET number = 9"):
        with pytest.raises(DatabaseError):
            raw(EMPTY_SCOPE, sql)
        with pytest.raises(DatabaseError), transaction.atomic(), connection.cursor() as cur:
            cur.execute(sql)  # حتى مالك الجداول


def test_unit_identity_is_fixed_in_db(unit):
    with pytest.raises(DatabaseError), transaction.atomic(), connection.cursor() as cur:
        cur.execute("UPDATE core_unit SET code = 'ZZZ' WHERE code = 'OFF-01'")


def test_audit_visibility_scopes(api, world):
    labels = lambda who: " ".join(x["label"] for x in api(who).get("audit")["items"])
    assert "وثيقة DST-1" in labels("dm1")
    assert "وثيقة DST-2" not in labels("dm1") and "وثيقة OFF" not in labels("dm1")
    assert "وثيقة OFF-01" in labels("manager") and "وثيقة DST" not in labels("manager")
    assert "وثيقة" not in labels("admin")
    api("clerk1").get("audit", 403)
    assert Document.objects.count() == 4
