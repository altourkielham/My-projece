"""نسخ احتياطية مشفرة (AES-256-GCM متسلسل) تشمل قاعدة البيانات والملفات ومفاتيح التبادل."""
import base64
import hashlib
import json
import os
import shutil
import struct
import subprocess
import tarfile
import tempfile
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.conf import settings
from django.utils import timezone

MAGIC = b"RMBAK1\n"
CHUNK = 1024 * 1024


class BackupError(Exception):
    pass


def _key():
    raw = settings.BACKUP_KEY
    if not raw:
        raise BackupError("مفتاح النسخ الاحتياطي BACKUP_KEY غير مضبوط")
    try:
        key = base64.b64decode(raw, validate=True)
    except ValueError:
        key = b""
    if len(key) != 32:
        raise BackupError("BACKUP_KEY يجب أن يكون 32 بايت بترميز base64")
    return key


class _Encryptor:
    def __init__(self, out):
        self.out, self.aes, self.prefix, self.n, self.buf = out, AESGCM(_key()), os.urandom(7), 0, bytearray()
        out.write(MAGIC + self.prefix)

    def write(self, data):
        self.buf += data
        while len(self.buf) > CHUNK:
            self._flush(bytes(self.buf[:CHUNK]), 0)
            del self.buf[:CHUNK]
        return len(data)

    def _flush(self, chunk, last):
        self.out.write(self.aes.encrypt(self.prefix + struct.pack(">IB", self.n, last), chunk, MAGIC))
        self.n += 1

    def close(self):  # القطعة الأخيرة موسومة، فيُكتشف أي بتر للملف
        self._flush(bytes(self.buf), 1)


class _Decryptor:
    def __init__(self, src):
        head = src.read(len(MAGIC) + 7)
        if not head.startswith(MAGIC):
            raise BackupError("الملف ليس نسخة احتياطية صالحة")
        self.src, self.aes, self.prefix, self.n = src, AESGCM(_key()), head[len(MAGIC):], 0
        self.next, self.buf, self.done = src.read(CHUNK + 16), bytearray(), False

    def read(self, size=-1):
        while not self.done and (size < 0 or len(self.buf) < size):
            chunk, self.next = self.next, self.src.read(CHUNK + 16)
            last = 0 if self.next else 1
            try:
                self.buf += self.aes.decrypt(self.prefix + struct.pack(">IB", self.n, last), chunk, MAGIC)
            except InvalidTag:
                raise BackupError("فشل فك التشفير: المفتاح غير صحيح أو الملف تالف")
            self.n, self.done = self.n + 1, bool(last)
        size = len(self.buf) if size < 0 else size
        out = bytes(self.buf[:size])
        del self.buf[:size]
        return out


def _pg(*args):
    db = settings.DATABASES["default"]
    env = {**os.environ, "PGPASSWORD": db["PASSWORD"] or ""}
    cmd = [args[0], "-h", db["HOST"], "-p", str(db["PORT"]), "-U", db["USER"], *args[1:]]
    r = subprocess.run(cmd, env=env, capture_output=True, text=True)
    if r.returncode:
        raise BackupError(f"{args[0]}: {r.stderr.strip()[-600:]}")


def _db_name():
    from django.db import connection
    return connection.settings_dict["NAME"]


def create(kind="manual"):
    root = Path(settings.BACKUP_ROOT)
    root.mkdir(parents=True, exist_ok=True)
    name = f"records-{timezone.localtime():%Y%m%d-%H%M%S}-{kind}.rmbak"
    target, partial = root / name, root / (name + ".partial")
    try:
        with tempfile.TemporaryDirectory(dir=root) as tmp, \
                open(os.open(partial, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as out:
            # القاعدة أولاً ثم الملفات: الملفات تُضاف ولا تُعدّل، فكل ما تشير إليه القاعدة موجود
            dump = Path(tmp) / "db.dump"
            _pg("pg_dump", "-Fc", "--no-owner", "-f", str(dump), _db_name())
            meta = Path(tmp) / "meta.json"
            meta.write_text(json.dumps({"created": timezone.now().isoformat(), "site": settings.SITE_UNIT_CODE or "SEC",
                                        "dump_sha256": hashlib.sha256(dump.read_bytes()).hexdigest()}))
            enc = _Encryptor(out)
            with tarfile.open(fileobj=enc, mode="w|") as tar:
                tar.add(meta, "meta.json")
                tar.add(dump, "db.dump")
                if Path(settings.MEDIA_ROOT).exists():
                    tar.add(settings.MEDIA_ROOT, "media", filter=lambda i: None if "/.preview" in i.name else i)
                if Path(settings.KEYS_ROOT).exists():
                    tar.add(settings.KEYS_ROOT, "keys")
            enc.close()
            out.flush()
            os.fsync(out.fileno())
        os.replace(partial, target)
    finally:
        partial.unlink(missing_ok=True)
    verify(target)
    return target


def verify(path):
    """قراءة النسخة كاملة وفك تشفيرها والتأكد من سلامة ملف القاعدة داخلها."""
    meta, digest = None, None
    with open(path, "rb") as f:
        reader = _Decryptor(f)
        with tarfile.open(fileobj=reader, mode="r|") as tar:
            for m in tar:
                if m.name == "meta.json":
                    meta = json.loads(tar.extractfile(m).read())
                elif m.name == "db.dump":
                    h, src = hashlib.sha256(), tar.extractfile(m)
                    while block := src.read(CHUNK):
                        h.update(block)
                    digest = h.hexdigest()
        while reader.read(CHUNK):
            pass
    if not meta or meta["dump_sha256"] != digest:
        raise BackupError("محتوى النسخة الاحتياطية غير سليم")
    return meta


def restore(path):
    """يستبدل البيانات الحالية بمحتوى النسخة. يجب إيقاف التطبيق أولاً (يتولى ذلك restore.sh)."""
    from django.db import connection
    meta = verify(path)
    media = Path(settings.MEDIA_ROOT)
    media.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=media) as tmp, open(path, "rb") as f:
        with tarfile.open(fileobj=_Decryptor(f), mode="r|") as tar:
            tar.extractall(tmp, filter="data")
        name = _db_name()
        with connection.cursor() as cur:
            cur.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
        connection.close()
        _pg("pg_restore", "--no-owner", "--single-transaction", "--exit-on-error", "-d", name, str(Path(tmp) / "db.dump"))
        # الملفات الحالية تُنقل جانباً ولا تُحذف
        old = media / f".before-restore-{timezone.localtime():%Y%m%d-%H%M%S}"
        old.mkdir()
        for item in list(media.iterdir()):
            if not item.name.startswith((".before-restore", Path(tmp).name)):
                shutil.move(str(item), old / item.name)
        for item in (Path(tmp) / "media").iterdir() if (Path(tmp) / "media").exists() else ():
            shutil.move(str(item), media / item.name)
        keys = Path(tmp) / "keys"
        if keys.exists():
            shutil.copytree(keys, settings.KEYS_ROOT, dirs_exist_ok=True)
    return meta


def prune(keep):
    """إبقاء أحدث النسخ وفق سياسة الاحتفاظ."""
    found = sorted(Path(settings.BACKUP_ROOT).glob("records-*.rmbak"), key=lambda p: p.stat().st_mtime, reverse=True)
    removed = found[keep:]
    for p in removed:
        p.unlink()
    return [p.name for p in removed]
