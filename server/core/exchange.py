"""تبادل الوثائق عبر حزم مشفرة وموقعة عند غياب الاتصال بين ناحية والقسم.

التشفير: X25519 + HKDF-SHA256 + AES-256-GCM بمفتاح مؤقت لكل حزمة، والتوقيع Ed25519.
الحزمة لا يفتحها إلا خادم المستلم، ولا تُقبل إلا من مرسل سُجل مفتاحه مسبقاً.
"""
import base64
import hashlib
import io
import json
import os
import struct
import uuid
import zipfile
from datetime import datetime, timedelta

from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from django.conf import settings
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import PermissionDenied, ValidationError

from . import constants as c, files
from .models import PackageLog, PeerKey, Submission, SubmissionEvent, SubmissionFile, Unit
from .services import _notify_district, _notify_section, add_event, audit

MAGIC = b"RMPKG1\n"
KEY_PREFIX = "RMKEY1:"
MAX_PACKAGE = 250 * 1024 * 1024
_RAW = (serialization.Encoding.Raw, serialization.PublicFormat.Raw)
b64, unb64 = (lambda b: base64.b64encode(b).decode()), base64.b64decode


def site_code():
    return settings.SITE_UNIT_CODE if settings.SITE_MODE == "DISTRICT" else c.SECTION_CODE


def _private():
    path = settings.KEYS_ROOT / "site.json"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        data = {"enc": b64(X25519PrivateKey.generate().private_bytes_raw()),
                "sig": b64(Ed25519PrivateKey.generate().private_bytes_raw())}
        try:
            with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
                json.dump(data, f)
        except FileExistsError:
            pass
    data = json.loads(path.read_text())
    return (X25519PrivateKey.from_private_bytes(unb64(data["enc"])),
            Ed25519PrivateKey.from_private_bytes(unb64(data["sig"])))


def public_key():
    enc, sig = _private()
    body = {"unit": site_code(), "enc": b64(enc.public_key().public_bytes(*_RAW)),
            "sig": b64(sig.public_key().public_bytes(*_RAW))}
    return KEY_PREFIX + b64(json.dumps(body, sort_keys=True).encode())


def fingerprint(key):
    h = hashlib.sha256(key.encode()).hexdigest()[:24].upper()
    return " ".join(h[i:i + 4] for i in range(0, 24, 4))


def parse_key(text):
    try:
        text = "".join(text.split())
        assert text.startswith(KEY_PREFIX)
        body = json.loads(unb64(text[len(KEY_PREFIX):], validate=True))
        enc = X25519PublicKey.from_public_bytes(unb64(body["enc"]))
        sig = Ed25519PublicKey.from_public_bytes(unb64(body["sig"]))
        return text, body["unit"], enc, sig
    except Exception:
        raise ValidationError({"key": "المفتاح غير صالح، تأكد من نسخه كاملاً"})


def register_peer(request, text):
    text, code, _, _ = parse_key(text)
    unit = Unit.objects.filter(code=code).first()
    if not unit or code == site_code():
        raise ValidationError({"key": "المفتاح لا يخص جهة أخرى معروفة"})
    if (settings.SITE_MODE == "CENTRAL") != (unit.kind == c.DISTRICT):
        raise ValidationError({"key": "هذا المفتاح لا يخص الطرف المقابل"})
    peer, _ = PeerKey.objects.update_or_create(unit=unit, defaults={
        "public_key": text, "added_by": request.user.full_name, "added_at": timezone.now()})
    audit(request, "exchange.key", f"تسجيل مفتاح {unit.name}", scope="system", fingerprint=fingerprint(text))
    return peer


def _peer(unit):
    peer = PeerKey.objects.filter(unit=unit).first()
    if not peer:
        raise ValidationError({"detail": f"لم يُسجل مفتاح التبادل الخاص بـ {unit.name}. يسجله مدير النظام"})
    return parse_key(peer.public_key)


def _derive(shared, header):
    return HKDF(hashes.SHA256(), 32, salt=None, info=MAGIC + hashlib.sha256(header).digest()).derive(shared)


def seal(plain, recipient, kind):
    _, _, enc, _ = _peer(recipient)
    eph = X25519PrivateKey.generate()
    header = json.dumps({"from": site_code(), "to": recipient.code, "kind": kind, "id": str(uuid.uuid4()),
                         "at": timezone.now().isoformat(), "eph": b64(eph.public_key().public_bytes(*_RAW))}).encode()
    nonce = os.urandom(12)
    cipher = AESGCM(_derive(eph.exchange(enc), header)).encrypt(nonce, plain, header)
    body = MAGIC + struct.pack(">I", len(header)) + header + nonce + cipher
    return body + _private()[1].sign(body)


def unseal(blob):
    bad = ValidationError({"detail": "الملف ليس حزمة تبادل صالحة"})
    if len(blob) < len(MAGIC) + 100 or not blob.startswith(MAGIC):
        raise bad
    body, signature = blob[:-64], blob[-64:]
    pos = len(MAGIC)
    size = struct.unpack(">I", body[pos:pos + 4])[0]
    if size > 4096:
        raise bad
    raw = body[pos + 4:pos + 4 + size]
    try:
        header = json.loads(raw)
        sender = Unit.objects.get(code=header["from"])
        eph = X25519PublicKey.from_public_bytes(unb64(header["eph"]))
    except Exception:
        raise bad
    if header.get("to") != site_code():
        raise ValidationError({"detail": "هذه الحزمة موجهة إلى جهة أخرى"})
    try:
        _peer(sender)[3].verify(signature, body)
        rest = body[pos + 4 + size:]
        plain = AESGCM(_derive(_private()[0].exchange(eph), raw)).decrypt(rest[:12], rest[12:], raw)
    except (InvalidSignature, InvalidTag, ValueError):
        raise ValidationError({"detail": "فشل التحقق من الحزمة: قد تكون معدلة أو من مصدر غير موثوق"})
    return header, sender, plain


def _events(sub):
    return [{"id": str(e.id), "action": e.action, "status": e.status, "note": e.note, "user_name": e.user_name,
             "side": e.side, "at": e.at.isoformat()} for e in sub.events.all()]


def _merge_events(sub, events, side):
    known = {str(i) for i in sub.events.values_list("id", flat=True)}
    fresh = [e for e in events if e["id"] not in known and e["side"] == side]
    for e in fresh:
        SubmissionEvent(id=uuid.UUID(e["id"]), submission=sub, action=str(e["action"])[:20], status=str(e["status"])[:14],
                        note=str(e["note"]), user_name=str(e["user_name"])[:120], side=side,
                        at=parse_datetime(e["at"])).save(force_insert=True)
    return fresh


def _record(request, direction, peer, kind, items):
    PackageLog.objects.create(direction=direction, peer=peer, kind=kind, items=items, user_name=request.user.full_name)
    scope = str(request.user.unit_id) if request.access.is_district else "section"
    audit(request, f"exchange.{direction}", f"{peer.name}: {items} معاملة", scope=scope, kind=kind)


def _guard(request, sides):
    request.access.require("exchange")
    if request.access.submission_scope == "":
        raise PermissionDenied("لا تملك صلاحية الاطلاع على المعاملات")
    if settings.SITE_MODE not in sides:
        raise ValidationError({"detail": "العملية غير متاحة على هذا الخادم"})


# ---------- الناحية: تصدير المعاملات ----------
FIELDS = ("number", "source_version", "revision", "data", "title", "doc_type", "ref_number", "cover_note",
          "created_by_name")


def export_submissions(request, include_previous=False):
    _guard(request, ["DISTRICT"])
    section = Unit.objects.get(code=c.SECTION_CODE)
    _peer(section)
    subs = Submission.objects.select_for_update().exclude(status=c.DRAFT).filter(district=request.user.unit)
    recent = timezone.now() - timedelta(days=180)
    # الجديدة أولاً، ثم المعلقة سابقاً عند الطلب أو إن أضيفت إليها رسائل
    chosen = [s for s in subs.filter(sent_at__gte=recent).order_by("sent_at") if s.exported_at is None or include_previous
              or s.events.filter(side="district", at__gt=s.exported_at).exists()]
    out, total, packed, items = io.BytesIO(), 0, [], []
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for s in chosen:
            fs = list(s.files.all())
            size = sum(f.size for f in fs)
            if packed and total + size > MAX_PACKAGE:
                break
            total += size
            packed.append(s)
            items.append({"id": str(s.id), "source_document_id": str(s.source_document_id),
                          "sent_at": s.sent_at.isoformat(), **{k: getattr(s, k) for k in FIELDS}, "events": _events(s),
                          "files": [{"id": str(f.id), "name": f.name, "sha256": f.sha256} for f in fs]})
            for f in fs:
                z.write(files.full_path(f.path), f"files/{f.id}")
        z.writestr("manifest.json", json.dumps({"submissions": items}, ensure_ascii=False))
    if not packed:
        raise ValidationError({"detail": "لا توجد معاملات جديدة للتصدير"})
    blob = seal(out.getvalue(), section, "submissions")
    now = timezone.now()
    for s in packed:
        s.exported_at = now
        s.save(update_fields=["exported_at", "updated_at"])
    _record(request, "export", section, "submissions", len(packed))
    return blob, len(packed), len(chosen) - len(packed)


# ---------- القسم: استيراد المعاملات ----------
def import_package(request, blob):
    _guard(request, ["CENTRAL", "DISTRICT"])
    header, sender, plain = unseal(blob)
    try:
        z = zipfile.ZipFile(io.BytesIO(plain))
        manifest = json.loads(z.read("manifest.json"))
        kind = header["kind"]
        if kind == "submissions" and settings.SITE_MODE == "CENTRAL" and sender.kind == c.DISTRICT:
            result = _import_submissions(request, sender, manifest, z)
        elif kind == "responses" and settings.SITE_MODE == "DISTRICT" and sender.code == c.SECTION_CODE:
            result = _import_responses(request, manifest)
        else:
            raise ValidationError({"detail": "نوع الحزمة لا يناسب هذا الخادم"})
    except (KeyError, zipfile.BadZipFile, json.JSONDecodeError):
        raise ValidationError({"detail": "محتوى الحزمة غير مكتمل"})
    _record(request, "import", sender, kind, result["new"] + result["updated"])
    return {**result, "sender": sender.name, "created_at": header["at"]}


def _import_submissions(request, district, manifest, z):
    new = updated = skipped = 0
    for item in manifest["submissions"]:
        sub = Submission.objects.filter(pk=item["id"]).first()
        if sub:  # استيراد الحزمة نفسها مرتين لا يكرر شيئاً
            if sub.district_id != district.id:
                raise ValidationError({"detail": "الحزمة تحتوي على معاملة تخص ناحية أخرى"})
            fresh = _merge_events(sub, item["events"], "district")
            if any(e["action"] == "comment" for e in fresh):
                _notify_section(sub, f"رسالة من {district.name}")
            updated, skipped = updated + bool(fresh), skipped + (not fresh)
            continue
        if item["doc_type"] not in c.DOC_TYPE_LABELS or not item["number"].startswith(f"TX-{district.code}L-"):
            raise ValidationError({"detail": "الحزمة تحتوي على بيانات غير صالحة"})
        sub = Submission(id=uuid.UUID(item["id"]), district=district, status=c.ARRIVED, via_package=True,
                         source_document_id=uuid.UUID(item["source_document_id"]),
                         sent_at=datetime.fromisoformat(item["sent_at"]), **{k: item[k] for k in FIELDS})
        sub.save(force_insert=True)
        for f in item["files"]:
            stored = files.store(f["name"], [z.read(f"files/{uuid.UUID(f['id'])}")], "submissions")
            if stored["sha256"] != f["sha256"]:
                raise ValidationError({"detail": f"الملف {f['name']} تالف داخل الحزمة"})
            SubmissionFile(submission=sub, **stored).save(force_insert=True)
        _merge_events(sub, item["events"], "district")
        add_event(sub, "arrived", request.user, "section", "وصلت عبر حزمة مشفرة")
        _notify_section(sub, f"معاملة جديدة من {district.name}")
        new += 1
    return {"new": new, "updated": updated, "skipped": skipped}


# ---------- القسم: تصدير الردود ----------
def export_responses(request, district):
    _guard(request, ["CENTRAL"])
    subs = Submission.objects.filter(district=district, via_package=True,
                                     updated_at__gte=timezone.now() - timedelta(days=365))
    items = [{"id": str(s.id), "status": s.status, "decision_note": s.decision_note, "section_ref": s.section_ref,
              "reviewer_name": s.reviewer_name, "decided_at": s.decided_at.isoformat() if s.decided_at else None,
              "events": _events(s)} for s in subs]
    if not items:
        raise ValidationError({"detail": "لا توجد معاملات واردة بالحزم من هذه الناحية"})
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps({"responses": items}, ensure_ascii=False))
    blob = seal(out.getvalue(), district, "responses")
    _record(request, "export", district, "responses", len(items))
    return blob, len(items)


def _import_responses(request, manifest):
    updated = skipped = 0
    final = (c.APPROVED, c.REJECTED, c.RETURNED)
    for item in manifest["responses"]:
        sub = Submission.objects.select_for_update().filter(pk=item["id"], district=request.user.unit).first()
        if not sub or item["status"] not in c.SUB_STATUS_LABELS:
            skipped += 1
            continue
        fresh = _merge_events(sub, item["events"], "section")
        changed = False
        # القرار النهائي لا تلغيه حزمة أقدم تصل متأخرة
        if item["status"] != sub.status and sub.status not in final:
            sub.status = item["status"]
            sub.decision_note, sub.section_ref = item["decision_note"], item["section_ref"]
            sub.reviewer_name = item["reviewer_name"]
            sub.decided_at = parse_datetime(item["decided_at"]) if item["decided_at"] else None
            changed = True
            if sub.status in final:
                _notify_district(sub, f"معاملتك {c.SUB_STATUS_LABELS[sub.status]}")
        if any(e["action"] == "comment" for e in fresh):
            _notify_district(sub, "رسالة من القسم على معاملة")
        sub.save()
        updated, skipped = updated + bool(changed or fresh), skipped + (not (changed or fresh))
    return {"new": 0, "updated": updated, "skipped": skipped}
