import pytest

from core import constants as c
from core.models import AuditLog, Session, Unit, User

from .conftest import PASSWORD, USERS, Api, login


@pytest.mark.parametrize("name", USERS)
def test_every_role_can_login_and_gets_its_scope(api, name):
    me = api(name).get("auth/me")
    role, code = USERS[name]
    assert me["role"] == role and me["unit"]["code"] == code
    codes = {u["code"] for u in me["units"]}
    if role == c.SYSADMIN:
        assert codes == set()
    elif role in (c.SECTION_MANAGER, c.SECTION_RECORDS):
        assert len(codes) == 12 and not any(x.startswith("DST") for x in codes)
    else:
        assert codes == {code}


def test_units_are_seeded(db):
    assert Unit.objects.filter(kind=c.OFFICE).count() == 11
    assert list(Unit.objects.filter(kind=c.DISTRICT).values_list("name", flat=True)) == [n for _, n in c.DISTRICTS]


def test_rename_office_keeps_id_and_documents(api, unit, doc_data):
    doc = api("clerk1").post("documents", doc_data("OFF-01"), 201)
    office = unit("OFF-01")
    r = api("manager").patch(f"units/{office.id}", {"name": "مكتب التخطيط"})
    assert r["id"] == str(office.id) and r["code"] == "OFF-01"
    again = api("clerk1").get(f"documents/{doc['id']}")
    assert again["unit"]["name"] == "مكتب التخطيط" and again["ref_number"] == doc["ref_number"]
    assert api("manager").get("registers", unit=str(office.id))["items"][0]["count"] == 1
    assert api("manager").patch(f"units/{unit('OFF-02').id}", {"name": "مكتب التخطيط"}, 409)["code"] == "duplicate_name"
    api("head1").patch(f"units/{office.id}", {"name": "اسم آخر"}, 403)
    api("manager").patch(f"units/{unit('DST-1').id}", {"name": "اسم آخر"}, 403)


def test_wrong_password_lockout_and_unlock(api, make_user):
    make_user("victim", c.OFFICE_CLERK, "OFF-01")
    for _ in range(5):
        Api().post("auth/login", {"username": "victim", "password": "bad"}, 400)
    assert Api().post("auth/login", {"username": "victim", "password": PASSWORD}, 429)["code"] == "locked"
    # حساب آخر من الجهاز نفسه لا يتأثر
    make_user("other", c.OFFICE_CLERK, "OFF-01")
    login("other")
    assert AuditLog.objects.filter(action="auth.failed", username="victim").count() == 5
    uid = User.objects.get(username="victim").id
    temp = api("manager").post(f"users/{uid}/password")["temporary_password"]
    login("victim", temp)


def test_passwords_are_hashed_and_tokens_not_stored(make_user, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.Argon2PasswordHasher"]
    u = make_user("hashme", c.OFFICE_CLERK, "OFF-01")
    assert u.password.startswith("argon2$")
    a = login("hashme")
    assert not Session.objects.filter(token_hash=a.token).exists()


def test_temporary_password_must_be_changed(api, unit):
    r = api("admin").post("users", {"username": "newmanager", "full_name": "مدير جديد", "role": c.DISTRICT_MANAGER,
                                    "unit": str(unit("DST-3").id)}, 201)
    a = login("newmanager", r["temporary_password"])
    assert a.get("documents", 403)["code"] == "password_change_required"
    a.post("auth/password", {"current_password": r["temporary_password"], "new_password": "12345678901"}, 400)
    a.post("auth/password", {"current_password": r["temporary_password"], "new_password": "Qamar-Najm-77"})
    a.get("documents")


def test_logout_disable_and_expiry_end_sessions(api, make_user):
    a = api("clerk1")
    a.post("auth/logout")
    a.get("auth/me", 401)
    u = make_user("temp", c.OFFICE_CLERK, "OFF-01")
    b = login("temp")
    api("manager").patch(f"users/{u.id}", {"is_active": False})
    b.get("auth/me", 401)
    Api().post("auth/login", {"username": "temp", "password": PASSWORD}, 400)
    d = api("clerk2")
    Session.objects.filter(user__username="clerk2").update(last_used_at="2020-01-01T00:00Z")
    d.get("auth/me", 401)
    Api().get("documents", 401)
    Api("forged").get("documents", 401)


def test_user_management_boundaries(api, unit):
    def new(actor, name, role, code, expect, **kw):
        return api(actor).post("users", {"username": name, "full_name": "موظف جديد", "role": role,
                                         "unit": str(unit(code).id), **kw}, expect)
    new("dm1", "ok1", c.DISTRICT_ENTRY, "DST-1", 201)
    new("dm1", "bad1", c.DISTRICT_ENTRY, "DST-2", 403)          # ناحية أخرى
    new("dm1", "bad2", c.DISTRICT_MANAGER, "DST-1", 403)        # دور أعلى
    new("dm1", "bad3", c.SECTION_RECORDS, "SEC", 403)
    new("head1", "ok2", c.OFFICE_CLERK, "OFF-01", 201)
    new("head1", "bad4", c.OFFICE_CLERK, "OFF-02", 403)
    new("clerk1", "bad5", c.OFFICE_CLERK, "OFF-01", 403)
    new("manager", "bad6", c.DISTRICT_ENTRY, "DST-1", 403)
    new("manager", "bad7", c.SYSADMIN, "SEC", 403)
    new("admin", "ok1", c.DISTRICT_ENTRY, "DST-1", 409)       # اسم مكرر
    # لا يمنح أحد ما لا يملك، ولا صلاحيات لا تناسب الدور
    new("head1", "bad8", c.OFFICE_CLERK, "OFF-01", 403, perms=["view", "manage_archive"])
    new("admin", "bad9", c.DISTRICT_ENTRY, "DST-1", 400, perms=["view", "review"])
    new("admin", "bad10", c.SYSADMIN, "SEC", 400, perms=["view"])
    listed = {u["unit"]["code"] for u in api("dm1").get("users")["items"]}
    assert listed == {"DST-1"}
    dm2 = User.objects.get(username="dm2") if User.objects.filter(username="dm2").exists() else None
    api("dm2")
    de2 = api("de2") and User.objects.get(username="de2")
    api("dm1").get(f"users/{de2.id}", 404)
    api("dm1").post(f"users/{de2.id}/password", expect=404)
    me = User.objects.get(username="admin")
    api("admin").patch(f"users/{me.id}", {"perms": []}, 403)
    assert dm2 is None or dm2.is_active


def test_denied_permission_is_enforced_on_server(api, doc_data):
    doc = api("dr1").post("documents", doc_data("DST-1"), 201)
    u = User.objects.get(username="dr1")
    keep = [p for p in c.ROLE_PERMS[c.DISTRICT_RECORDS] if p not in ("print", "export", "approve")]
    api("dm1").patch(f"users/{u.id}", {"perms": keep})
    api("dr1").get(f"documents/{doc['id']}/print", 403)
    api("dr1").get("documents/export", 403)
    api("dr1").post(f"documents/{doc['id']}/approve", expect=403)
    api("dr1").get(f"documents/{doc['id']}")


def test_settings_only_for_admin(api):
    api("manager").get("settings", 403)
    api("admin").patch("settings", {"system_name": "سجلات القسم", "backup_keep": 7})
    assert Api().get("info")["system_name"] == "سجلات القسم"
    api("admin").patch("settings", {"backup_keep": 0}, 400)
    api("admin").patch("settings", {"nope": 1}, 400)
    api("admin").post("backups", expect=201)
    api("admin").post("backups", expect=409)
    api("dm1").get("backups", 403)


def test_malformed_input_is_400_not_500(api, doc_data):
    a = api("clerk1")
    a.post("documents", {**doc_data("OFF-01"), "unit": "junk"}, 400)
    a.post("documents", {**doc_data("OFF-01"), "title": "ا\x00ب"}, 400)
    a.post("documents", {**doc_data("OFF-01"), "attachments": ["x"]}, 400)
    a.post("documents", {**doc_data("OFF-01"), "id": "zz"}, 400)
    a.get("documents", 400, year="abc")
    a.get("documents", 400, date_from="2026-99-99")
    a.get("documents", 400, unit="1")
    a.get("documents", page="zzz")
    api("manager").patch(f"users/{User.objects.get(username='clerk1').id}", {"grants": [{"unit": "x"}]}, 400)
    api("de1").post("submissions", {"document": "junk"}, 400)
    api("clerk1").post("auth/login", {"username": "a\x00b", "password": "x"}, 400)
    a.post("notifications", {"id": "junk"}, 400)
    a.get("documents", 400, q="ا\x00ب")
