"""اختبار على خوادم فعلية: خادم مركزي وخادم ناحية مستقلان، بقاعدتي بيانات وحساب محدود الصلاحيات،
يتبادلان الحزم المشفرة، ثم نسخ احتياطي واستعادة كاملان."""
import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import psycopg
import pytest

from .conftest import pdf_bytes

ROOT = Path(__file__).resolve().parent.parent


class Server:
    def __init__(self, name, tmp, **env):
        self.db, self.tmp = f"e2e_{name}_{uuid.uuid4().hex[:6]}", tmp / name
        self.env = {**os.environ, "DB_NAME": self.db, "MEDIA_ROOT": f"{self.tmp}/media", "BACKUP_ROOT": f"{self.tmp}/backups",
                    "KEYS_ROOT": f"{self.tmp}/keys", "DJANGO_SETTINGS_MODULE": "config.settings", **env}
        self.owner = dict(host=self.env.get("DB_HOST", "127.0.0.1"), port=self.env.get("DB_PORT", "5432"),
                          user="records_owner", password=self.env["DB_OWNER_PASSWORD"])
        with psycopg.connect(**self.owner, dbname="postgres", autocommit=True) as c:
            c.execute(f"CREATE DATABASE {self.db}")
        self.manage("migrate", "-v0")
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        self.start()

    def manage(self, *args, ok=True):
        r = subprocess.run([sys.executable, "manage.py", *args], cwd=ROOT, env={**self.env, "DB_ROLE": "owner"},
                           capture_output=True, text=True)
        assert not ok or r.returncode == 0, r.stderr[-1500:]
        return r.stdout if ok else r

    def start(self):
        self.proc = subprocess.Popen([sys.executable, "-m", "gunicorn", "config.wsgi", "-b", f"127.0.0.1:{self.port}", "--threads", "4",
                                      "--log-level", "warning"], cwd=ROOT, env={**self.env, "DB_ROLE": "app"})
        for _ in range(80):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{self.port}/api/info", timeout=2).read()
                return
            except OSError:
                time.sleep(0.1)
        raise AssertionError("الخادم لم يبدأ")

    def stop(self):
        self.proc.terminate()
        self.proc.wait(10)

    def drop(self):
        self.stop()
        with psycopg.connect(**self.owner, dbname="postgres", autocommit=True) as c:
            c.execute(f"DROP DATABASE {self.db} WITH (FORCE)")

    def call(self, method, path, token=None, data=None, file=None, expect=(200, 201)):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        body = None
        if file:
            b = uuid.uuid4().hex
            headers["Content-Type"] = f"multipart/form-data; boundary={b}"
            body = (f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{file[0]}"\r\n\r\n'.encode()
                    + file[1] + f"\r\n--{b}--\r\n".encode())
        elif data is not None:
            headers["Content-Type"], body = "application/json", json.dumps(data).encode()
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}/api/{path}", body, headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                status, raw, kind = r.status, r.read(), r.headers["Content-Type"]
        except urllib.error.HTTPError as e:
            status, raw, kind = e.code, e.read(), e.headers["Content-Type"]
        assert status in (expect if isinstance(expect, tuple) else (expect,)), (path, status, raw[:400].decode(errors="replace"))
        return json.loads(raw) if "json" in (kind or "") else raw

    def login(self, username, password):
        """دخول بكلمة مؤقتة ثم تغييرها."""
        t = self.call("POST", "auth/login", data={"username": username, "password": password})["token"]
        self.call("POST", "auth/password", t, {"current_password": password, "new_password": f"Nakhla-{username}-88"})
        return t

    def admin(self):
        out = self.manage("create_admin", "root")
        return self.login("root", re.search(r"المؤقتة: (\S+)", out)[1])

    def user(self, admin, name, role, code):
        o = self.call("GET", "users/options", admin)
        unit = next(u["id"] for u in o["units"] if u["code"] == code)
        r = self.call("POST", "users", admin, {"username": name, "full_name": f"اسم {name}", "role": role, "unit": unit})
        return self.login(name, r["temporary_password"]), unit


@pytest.fixture(scope="module")
def servers(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("sites")
    a = Server("central", tmp, SITE_MODE="CENTRAL")
    b = Server("district", tmp, SITE_MODE="DISTRICT", SITE_UNIT_CODE="DST-3")
    yield a, b
    a.drop(), b.drop()


def test_encrypted_package_exchange_then_backup_restore(servers):
    central, remote = servers
    ca, ra = central.admin(), remote.admin()
    records, sec = central.user(ca, "records", "section_records", "SEC")
    entry, dst = remote.user(ra, "manager3", "district_manager", "DST-3")
    assert remote.call("POST", "users", ra, {"username": "wrong", "full_name": "ناحية أخرى", "role": "district_entry", "unit": sec}, expect=400)

    pdf = pdf_bytes("وثيقة منقولة على قرص")
    att = remote.call("POST", "attachments", entry, file=("book.pdf", pdf))["id"]
    doc = remote.call("POST", "documents", entry, {"unit": dst, "doc_type": "outgoing", "title": "كتاب القورية", "issuer": "الناحية",
                                                   "doc_date": "2026-02-01", "status": "approved", "attachments": [att]})
    sub = remote.call("POST", "submissions", entry, {"document": doc["id"]})
    assert "L-" in sub["number"]
    # لا تصدير قبل تسجيل مفتاح القسم
    remote.call("POST", "exchange/export", entry, {}, expect=400)
    ck, rk = central.call("GET", "exchange", ca)["public_key"], remote.call("GET", "exchange", ra)["public_key"]
    remote.call("POST", "exchange/key", entry, {"key": ck}, expect=403)
    remote.call("POST", "exchange/key", ra, {"key": rk}, expect=400)
    remote.call("POST", "exchange/key", ra, {"key": ck})
    package = remote.call("POST", "exchange/export", entry, {})
    assert "كتاب القورية".encode() not in package and b"%PDF" not in package

    central.call("POST", "exchange/import", records, file=("p.rmpkg", package), expect=400)  # مرسل غير مسجل
    central.call("POST", "exchange/key", ca, {"key": rk})
    tampered = bytearray(package)
    tampered[-200] ^= 1
    central.call("POST", "exchange/import", records, file=("p.rmpkg", bytes(tampered)), expect=400)
    central.call("POST", "exchange/import", ca, file=("p.rmpkg", package), expect=403)
    remote.call("POST", "exchange/import", entry, file=("p.rmpkg", package), expect=400)  # موجهة إلى جهة أخرى
    assert central.call("POST", "exchange/import", records, file=("p.rmpkg", package))["new"] == 1
    again = central.call("POST", "exchange/import", records, file=("p.rmpkg", package))
    assert again["new"] == 0 and central.call("GET", "submissions", records)["total"] == 1  # لا تكرار

    full = central.call("GET", f"submissions/{sub['id']}", records)
    assert full["status"] == "arrived" and full["via_package"]
    assert central.call("GET", f"submission-files/{full['files'][0]['id']}/download", records) == pdf
    central.call("POST", f"submissions/{sub['id']}/comment", records, {"note": "استلمنا الكتاب"})
    old_reply = central.call("POST", "exchange/export", records, {"district": dst})
    done = central.call("POST", f"submissions/{sub['id']}/approve", records, {"unit": sec, "note": "معتمد"})
    reply = central.call("POST", "exchange/export", records, {"district": dst})
    assert remote.call("POST", "exchange/import", entry, file=("r.rmpkg", reply))["updated"] == 1
    remote.call("POST", "exchange/import", entry, file=("r.rmpkg", old_reply))  # حزمة أقدم لا تلغي القرار
    got = remote.call("GET", f"submissions/{sub['id']}", entry)
    assert got["status"] == "approved" and got["section_ref"] and got["decision_note"] == "معتمد"
    assert [e["note"] for e in got["events"] if e["action"] == "comment"] == ["استلمنا الكتاب"]

    # ---- النسخ الاحتياطي والاستعادة ----
    copy = f"documents/{done['section_document_id']}"
    central.call("POST", "backups", ca)
    central.manage("worker", "--once")
    job = next(j for j in central.call("GET", "backups", ca)["items"] if j["kind"] == "يدوية")
    assert job["status"] == "done" and job["verified"], job
    raw = (central.tmp / "backups" / job["filename"]).read_bytes()
    assert b"PGDMP" not in raw and b"%PDF" not in raw
    file_id = central.call("GET", copy, records)["attachments"][0]["id"]
    central.call("PATCH", copy, records, {"title": "تعديل بعد النسخة", "base_version": 1})
    for f in (central.tmp / "media").rglob("*.pdf"):
        f.unlink()  # محاكاة فقدان الملفات
    central.call("GET", f"attachments/{file_id}/download", records, expect=500)
    central.stop()
    assert central.manage("backup", "restore", job["filename"], ok=False).returncode != 0  # يلزم التأكيد
    central.manage("backup", "restore", job["filename"], "--yes")
    central.start()
    restored = central.call("GET", copy, records)
    assert restored["title"] == "كتاب القورية" and restored["version"] == 1
    assert central.call("GET", f"attachments/{file_id}/download", records) == pdf
    # سياسات العزل وحماية السجل عادت مع الاستعادة
    with psycopg.connect(host=central.owner["host"], port=central.owner["port"], user="records_app",
                         password=central.env["DB_APP_PASSWORD"], dbname=central.db) as c:
        assert c.execute("SELECT count(*) FROM core_document").fetchone()[0] == 0
        with pytest.raises(psycopg.Error):
            c.execute("DELETE FROM core_auditlog")
    # نسخة تالفة أو بمفتاح خاطئ تُرفض
    bad = central.tmp / "backups" / "bad.rmbak"
    bad.write_bytes(raw[:-10])
    assert "فشل فك التشفير" in central.manage("backup", "verify", "bad.rmbak", ok=False).stderr
    key, central.env["BACKUP_KEY"] = central.env["BACKUP_KEY"], "B" * 43 + "="
    assert central.manage("backup", "verify", job["filename"], ok=False).returncode != 0
    central.env["BACKUP_KEY"] = key
