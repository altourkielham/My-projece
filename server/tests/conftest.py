"""الطلبات في الاختبارات تُنفذ بالحساب المحدود records_app، فتسري سياسات RLS كما في التشغيل الفعلي."""
import io
import json
import os

for k, v in {"SECRET_KEY": "test", "DB_ROLE": "owner", "DB_OWNER_PASSWORD": "devowner", "DB_APP_PASSWORD": "devapp",
             "BACKUP_KEY": "A" * 43 + "="}.items():
    os.environ.setdefault(k, v)

import pytest
from django.conf import settings
from django.db import connection
from django.test import Client

from core import constants as c
from core.models import Unit, User

PASSWORD = "Str0ng-Pass-2026"


def as_app():
    with connection.cursor() as cur:
        cur.execute("SET ROLE records_app")


def as_owner():
    with connection.cursor() as cur:
        cur.execute("RESET ROLE")


class Api:
    def __init__(self, token=None, ip="10.0.0.1"):
        self.client, self.token, self.ip = Client(raise_request_exception=True), token, ip

    def _call(self, method, path, data=None, files=None, expect=None, raw=False):
        headers = {"HTTP_X_REAL_IP": self.ip}
        if self.token:
            headers["HTTP_AUTHORIZATION"] = f"Bearer {self.token}"
        kw = {}
        if files:
            kw["data"] = files
        elif method == "get":
            kw["data"] = data or {}
        else:
            kw = {"data": json.dumps(data or {}, default=str), "content_type": "application/json"}
        as_app()
        try:
            r = getattr(self.client, method)("/api/" + path, **kw, **headers)
        finally:
            as_owner()
        if expect:
            assert r.status_code == expect, (r.status_code, r.content.decode()[:500])
        return r if raw else (r.json() if "json" in r.get("Content-Type", "") else r)

    def get(self, path, expect=200, **data):
        return self._call("get", path, data, expect=expect)

    def post(self, path, data=None, expect=200, **kw):
        return self._call("post", path, data, expect=expect, **kw)

    def patch(self, path, data=None, expect=200):
        return self._call("patch", path, data, expect=expect)

    def delete(self, path, expect=200):
        return self._call("delete", path, expect=expect)

    def upload(self, name, content, expect=201):
        f = io.BytesIO(content)
        f.name = name
        return self._call("post", "attachments", files={"file": f}, expect=expect)


@pytest.fixture(autouse=True)
def storage(tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path / "media"
    settings.BACKUP_ROOT = tmp_path / "backups"
    settings.KEYS_ROOT = tmp_path / "keys"
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher",
                                 "django.contrib.auth.hashers.Argon2PasswordHasher"]


@pytest.fixture
def unit(db):
    return lambda code: Unit.objects.get(code=code)


@pytest.fixture
def make_user(db):
    def make(username, role, code, **extra):
        return User.objects.create_user(username, PASSWORD, full_name=f"اسم {username}", role=role,
                                        unit=Unit.objects.get(code=code), must_change_password=False, **extra)
    return make


def login(username, password=PASSWORD, **kw):
    r = Api(**kw).post("auth/login", {"username": username, "password": password, "device": "test"})
    return Api(r["token"], **kw)


USERS = {
    "admin": (c.SYSADMIN, "SEC"), "manager": (c.SECTION_MANAGER, "SEC"), "records": (c.SECTION_RECORDS, "SEC"),
    "head1": (c.OFFICE_HEAD, "OFF-01"), "clerk1": (c.OFFICE_CLERK, "OFF-01"), "clerk2": (c.OFFICE_CLERK, "OFF-02"),
    "dm1": (c.DISTRICT_MANAGER, "DST-1"), "dr1": (c.DISTRICT_RECORDS, "DST-1"), "de1": (c.DISTRICT_ENTRY, "DST-1"),
    "reader1": (c.DISTRICT_READER, "DST-1"), "dm2": (c.DISTRICT_MANAGER, "DST-2"), "de2": (c.DISTRICT_ENTRY, "DST-2"),
}


@pytest.fixture
def api(make_user):
    """api("clerk1") → عميل مسجل الدخول بهذا المستخدم."""
    cache = {}

    def get(name):
        if name not in cache:
            if not User.objects.filter(username=name).exists():
                make_user(name, *USERS[name])
            cache[name] = login(name)
        return cache[name]
    return get


@pytest.fixture
def doc_data(unit):
    def data(code, **kw):
        return {"unit": str(unit(code).id), "doc_type": "report", "title": "تقرير الأعمال الشهري", "issuer": "الأمانة العامة",
                "doc_date": "2026-01-15", "summary": "ملخص", "status": "under_review", **kw}
    return data


def pdf_bytes(text="نص تجريبي"):
    from weasyprint import HTML
    return HTML(string=f"<p dir=rtl>{text}</p>").write_pdf()


def png_bytes(color="red", text=None, size=(300, 200)):
    from PIL import Image, ImageDraw, ImageFont
    im = Image.new("RGB", size, color)
    if text:
        ImageDraw.Draw(im).text((40, 40), text, fill="black", font=ImageFont.truetype(str(settings.FONTS_DIR / "Cairo-Bold.ttf"), 60))
    out = io.BytesIO()
    im.save(out, "PNG")
    return out.getvalue()
