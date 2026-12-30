"""قواعد العمل: الوثائق، الإصدارات، المعاملات، التدقيق، التنبيهات."""
import uuid

from django.conf import settings
from django.db import connection, IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError

from . import constants as c, files
from .access import role_perms
from .models import (Attachment, AuditLog, Document, DocumentVersion, Notification, Submission, SubmissionEvent,
                     SubmissionFile, Unit, User)
from .textutil import normalize, normalize_ref


class Conflict(APIException):
    status_code = 409
    default_code = "conflict"

    def __init__(self, detail, code="conflict", **extra):
        super().__init__(detail, code)
        self.extra = extra


# ---------- أدوات مشتركة ----------
def next_number(key):
    with connection.cursor() as cur:
        cur.execute("INSERT INTO core_counter (key, value) VALUES (%s, 1) "
                    "ON CONFLICT (key) DO UPDATE SET value = core_counter.value + 1 RETURNING value", [key])
        return cur.fetchone()[0]


def audit(request, action, label="", obj=None, scope="system", user=None, **details):
    from .auth import client_ip
    user = user or getattr(request, "user", None)
    AuditLog(user_id_ref=user.id if user else None, username=user.username if user else details.pop("username", ""),
             full_name=user.full_name if user else "", scope=str(scope), action=action, label=label[:300],
             object_type=type(obj).__name__.lower() if obj else "", object_id=str(obj.pk) if obj else "",
             details=details, ip=client_ip(request) if request else None).save(force_insert=True)


def scope_of(unit):
    return "section" if unit.internal else str(unit.id)


def notify(users, title, body="", link=None, exclude=None):
    kind = {"Document": "document", "Submission": "submission"}.get(type(link).__name__, "")
    Notification.objects.bulk_create([
        Notification(user=u, title=title, body=body[:400], link_type=kind, link_id=link.pk if link else None)
        for u in users if not exclude or u.pk != exclude.pk])


def users_with(perm, unit=None):
    """مستخدمو الجهة الذين يملكون الصلاحية (unit=None تعني كل مستخدمي القسم الداخلي)."""
    qs = User.objects.filter(is_active=True).select_related("unit")
    qs = qs.filter(unit=unit) if unit else qs.exclude(unit__kind=c.DISTRICT)
    return [u for u in qs if perm in role_perms(u.role, u.extra_perms, u.denied_perms)]


# ---------- الوثائق ----------
VERSIONED = ("doc_type", "ref_number", "title", "issuer", "doc_date", "received_date", "summary", "notes")


def snapshot(doc):
    return {f: (v.isoformat() if hasattr(v := getattr(doc, f), "isoformat") else v) for f in VERSIONED}


def _write_version(doc, user, reason):
    DocumentVersion(document=doc, number=doc.version, data=snapshot(doc), reason=reason[:300], created_by=user,
                    attachment_ids=[str(i) for i in doc.attachments.filter(current=True).values_list("id", flat=True)]
                    ).save(force_insert=True)


def _index(doc):
    doc.ref_norm = normalize_ref(doc.ref_number)
    doc.issuer_norm = normalize(doc.issuer)[:250]
    doc.search_text = normalize(" ".join([doc.ref_number, doc.ref_norm, doc.title, doc.issuer, doc.summary, doc.notes]))


def _ensure_ref_free(doc):
    dup = Document.objects.filter(unit=doc.unit, origin_unit=doc.origin_unit, ref_norm=doc.ref_norm,
                                  is_deleted=False).exclude(pk=doc.pk).first()
    if dup:
        raise Conflict(f"الرقم المرجعي «{doc.ref_number}» مستخدم سابقاً في الوثيقة: {dup.title}", "duplicate_ref",
                       document_id=str(dup.id))


def _attach(doc, ids, user):
    ids = [uuid.UUID(str(i)) for i in ids]
    found = {a.id: a for a in Attachment.objects.filter(id__in=ids)}
    if len(found) != len(set(ids)):
        raise ValidationError({"attachments": "أحد المرفقات غير موجود، أعد رفعه"})
    for a in found.values():
        if a.document_id is None and a.uploaded_by_id == user.id:
            a.document = doc
            a.current = True
            a.save(update_fields=["document", "current"])
        elif a.document_id != doc.id:
            raise ValidationError({"attachments": "المرفق مرتبط بوثيقة أخرى"})
    before = set(doc.attachments.filter(current=True).values_list("id", flat=True))
    doc.attachments.filter(current=True).exclude(id__in=ids).update(current=False)
    doc.attachments.filter(id__in=ids, current=False).update(current=True)
    return before != set(ids)


def _set_status(doc, status, user, note=""):
    doc.status, doc.status_note = status, note
    if status == c.APPROVED:
        doc.approved_at, doc.approved_by = timezone.now(), user


def create_document(request, data, attachment_ids, status, doc_id=None):
    access, user, unit = request.access, request.user, data["unit"]
    access.require("add", unit.id)
    if status == c.APPROVED:
        access.require("approve", unit.id)
    if doc_id:
        # إعادة المحاولة بعد انقطاع الشبكة لا تنشئ وثيقة ثانية
        existing = Document.objects.filter(pk=doc_id, created_by=user).first()
        if existing:
            return existing
    year = timezone.localdate().year
    doc = Document(id=doc_id or uuid.uuid4(), created_by=user, year=year, **data)
    doc.serial = next_number(f"doc:{unit.id}:{doc.doc_type}:{year}")
    if not doc.ref_number:
        doc.ref_number = f"{unit.code}/{c.TYPE_CODES[doc.doc_type]}/{year}/{doc.serial:05d}"
    _index(doc)
    _ensure_ref_free(doc)
    _set_status(doc, status, user)
    try:
        with transaction.atomic():
            doc.save(force_insert=True)
    except IntegrityError:
        raise Conflict("الوثيقة أو رقمها المرجعي مسجل مسبقاً", "duplicate_ref")
    _attach(doc, attachment_ids, user)
    _write_version(doc, user, "الإنشاء")
    audit(request, "document.create", f"{doc.ref_number} — {doc.title}", doc, scope_of(unit), status=status)
    if status == c.REVIEW:
        _notify_reviewers(doc, user)
    return doc


def _notify_reviewers(doc, user):
    users = [u for u in users_with("approve", doc.unit)]
    notify(users, "وثيقة بانتظار المراجعة", f"{doc.ref_number} — {doc.title}", doc, exclude=user)


def lock_document(pk):
    doc = Document.objects.select_for_update(of=("self",)).select_related("unit").filter(pk=pk, is_deleted=False).first()
    if not doc:
        raise PermissionDenied("لا تملك صلاحية تعديل هذه الوثيقة")
    return doc


def update_document(request, pk, data, attachment_ids, base_version, reason):
    access, user = request.access, request.user
    doc = lock_document(pk)
    access.require("edit", doc.unit_id)
    if doc.status in (c.APPROVED, c.REVIEW) and not access.can("approve", doc.unit_id):
        raise PermissionDenied("تعديل الوثائق المعتمدة أو قيد المراجعة يتطلب صلاحية الاعتماد")
    if doc.is_archived and not access.can("manage_archive", doc.unit_id):
        raise PermissionDenied("تعديل الوثائق المؤرشفة يتطلب صلاحية إدارة الأرشيف")
    if base_version != doc.version:
        raise Conflict("عدّل مستخدم آخر هذه الوثيقة أثناء عملك. حدّث الصفحة ثم أعد التعديل", "stale_version")
    if data.get("doc_type", doc.doc_type) != doc.doc_type:
        raise ValidationError({"doc_type": "لا يمكن نقل الوثيقة إلى سجل آخر بعد ترقيمها"})
    before = snapshot(doc)
    for k, v in data.items():
        if k in VERSIONED:
            setattr(doc, k, v)
    if not doc.ref_number:
        raise ValidationError({"ref_number": "الرقم المرجعي مطلوب"})
    _index(doc)
    _ensure_ref_free(doc)
    files_changed = _attach(doc, attachment_ids, user) if attachment_ids is not None else False
    after = snapshot(doc)
    changed = [k for k in after if after[k] != before[k]] + (["attachments"] if files_changed else [])
    if not changed:
        return doc
    doc.version += 1
    doc.save()
    _write_version(doc, user, reason or "تعديل البيانات")
    audit(request, "document.update", f"{doc.ref_number} — {doc.title}", doc, scope_of(doc.unit),
          version=doc.version, changed=changed, reason=reason)
    return doc


def document_action(request, pk, action, note=""):
    access, user = request.access, request.user
    doc = lock_document(pk)
    unit, can = doc.unit_id, access.can

    def need(*statuses):
        if doc.status not in statuses:
            raise Conflict(f"لا يمكن تنفيذ الإجراء لأن حالة الوثيقة: {c.DOC_STATUS_LABELS[doc.status]}", "bad_state")

    if action in ("return", "reject", "delete") and len(note) < 3:
        raise ValidationError({"note": "يجب ذكر السبب"})
    if action == "submit":
        if not (can("edit", unit) or can("add", unit)):
            access.require("edit", unit)
        need(c.DRAFT, c.RETURNED)
        _set_status(doc, c.REVIEW, user, note)
        _notify_reviewers(doc, user)
    elif action in ("approve", "return", "reject"):
        access.require("approve", unit)
        need(*((c.DRAFT, c.REVIEW, c.RETURNED) if action == "approve" else (c.REVIEW,)))
        status = {"approve": c.APPROVED, "return": c.RETURNED, "reject": c.REJECTED}[action]
        _set_status(doc, status, user, note)
        notify([doc.created_by], f"وثيقتك {c.DOC_STATUS_LABELS[status]}", f"{doc.ref_number} — {doc.title}", doc,
               exclude=user)
    elif action == "archive":
        access.require("manage_archive", unit)
        need(c.APPROVED)
        if doc.is_archived:
            raise Conflict("الوثيقة مؤرشفة مسبقاً", "bad_state")
        doc.is_archived, doc.archived_at, doc.archived_by = True, timezone.now(), user
    elif action == "unarchive":
        access.require("manage_archive", unit)
        doc.is_archived, doc.archived_at, doc.archived_by = False, None, None
    elif action == "delete":
        if doc.status == c.APPROVED or doc.is_archived:
            access.require("delete_approved", unit)
            if len(note) < 10:
                raise ValidationError({"note": "حذف وثيقة معتمدة يتطلب سبباً مفصلاً (10 أحرف على الأقل)"})
        elif doc.created_by_id != user.id or doc.status != c.DRAFT:
            access.require("approve", unit)
        # حذف إداري: تختفي من السجلات وتبقى الوثيقة وملفاتها وإصداراتها محفوظة على الخادم
        doc.is_deleted, doc.deleted_reason, doc.deleted_by, doc.deleted_at = True, note, user, timezone.now()
    else:
        raise ValidationError({"action": "إجراء غير معروف"})
    doc.save()
    audit(request, f"document.{action}", f"{doc.ref_number} — {doc.title}", doc, scope_of(doc.unit), note=note)
    return doc


# ---------- معاملات النواحي ----------
OPEN = (c.SENT, c.ARRIVED, c.REVIEW)


def add_event(sub, action, user, side, note=""):
    SubmissionEvent(submission=sub, action=action, status=sub.status, note=note, side=side,
                    user_name=user.full_name if user else "النظام").save(force_insert=True)


def _notify_section(sub, title, exclude=None):
    notify(users_with("review"), title, f"{sub.number} — {sub.title}", sub, exclude)


def _notify_district(sub, title, exclude=None):
    users = User.objects.filter(is_active=True, unit=sub.district,
                                role__in=[c.DISTRICT_MANAGER, c.DISTRICT_RECORDS])
    users = {u.id: u for u in users}
    author = User.objects.filter(pk=sub.created_by_id_ref, is_active=True).first() if sub.created_by_id_ref else None
    if author:
        users[author.id] = author
    notify(users.values(), title, f"{sub.number} — {sub.title}", sub, exclude)


def create_submission(request, doc_id, cover_note, send):
    access, user = request.access, request.user
    doc = Document.objects.select_related("unit").filter(pk=doc_id, is_deleted=False).first()
    if not doc:
        raise PermissionDenied("الوثيقة غير متاحة")
    access.require("send", doc.unit_id)
    if not access.is_district:
        raise PermissionDenied("الإرسال متاح لمكاتب النواحي فقط")
    with connection.cursor() as cur:  # منع إنشاء معاملتين متزامنتين للوثيقة نفسها
        cur.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", [str(doc.id)])
    if doc.status in (c.DRAFT, c.REJECTED):
        raise Conflict("احفظ الوثيقة في السجل أولاً؛ لا تُرسل المسودات أو الوثائق المرفوضة", "bad_state")
    last = Submission.objects.filter(source_document_id=doc.id).order_by("-revision").first()
    if last and last.status == c.DRAFT:
        raise Conflict(f"توجد مسودة إرسال سابقة لهذه الوثيقة: {last.number}", "draft_exists", submission_id=str(last.id))
    if last and last.source_version == doc.version and last.status in OPEN + (c.APPROVED,):
        raise Conflict(f"هذا الإصدار من الوثيقة مرسل سابقاً بالمعاملة {last.number}", "already_sent",
                       submission_id=str(last.id))
    year = timezone.localdate().year
    # خادم الناحية المستقل يستخدم تسلسلاً مميزاً (L) فلا تتعارض أرقامه مع الخادم المركزي
    prefix = f"TX-{doc.unit.code}{'L' if settings.SITE_MODE == 'DISTRICT' else ''}-{year}"
    data = {k: v for k, v in snapshot(doc).items() if k != "notes"}  # الملاحظات الداخلية لا تغادر الناحية
    sub = Submission(number=f"{prefix}-{next_number('sub:' + prefix):05d}", district=doc.unit,
                     source_document_id=doc.id, source_version=doc.version, revision=last.revision + 1 if last else 1,
                     data=data, title=doc.title, doc_type=doc.doc_type, ref_number=doc.ref_number,
                     cover_note=cover_note, created_by_name=user.full_name, created_by_id_ref=user.id)
    sub.save(force_insert=True)
    for a in doc.attachments.filter(current=True):
        SubmissionFile(submission=sub, **files.copy(a, "submissions")).save(force_insert=True)
    add_event(sub, "created", user, "district")
    audit(request, "submission.create", f"{sub.number} — {sub.title}", sub, doc.unit_id)
    if send:
        send_submission(request, sub.id)
        sub.refresh_from_db()
    return sub


def lock_submission(pk):
    sub = Submission.objects.select_for_update(of=("self",)).select_related("district").filter(pk=pk).first()
    if not sub:
        raise PermissionDenied("المعاملة غير متاحة")
    return sub


def send_submission(request, pk):
    sub = lock_submission(pk)
    request.access.require("send", sub.district_id)
    if sub.status != c.DRAFT:
        raise Conflict("المعاملة مرسلة سابقاً", "bad_state")
    sub.status, sub.sent_at = c.SENT, timezone.now()
    sub.save()
    add_event(sub, "sent", request.user, "district", sub.cover_note)
    audit(request, "submission.send", f"{sub.number} — {sub.title}", sub, sub.district_id)
    if settings.SITE_MODE == "CENTRAL":
        _notify_section(sub, f"معاملة جديدة من {sub.district.name}")
    return sub


def mark_arrived(user):
    """تسجيل الوصول عند ظهور المعاملة لأول مرة في صندوق وارد القسم."""
    for sub in Submission.objects.select_for_update(of=("self",), skip_locked=True).filter(status=c.SENT):
        sub.status = c.ARRIVED
        sub.save(update_fields=["status", "updated_at"])
        add_event(sub, "arrived", user, "section")


def comment_submission(request, pk, note):
    sub = lock_submission(pk)
    if not note:
        raise ValidationError({"note": "اكتب نص الرسالة"})
    if sub.status == c.DRAFT:
        raise Conflict("المعاملة لم تُرسل بعد", "bad_state")
    district = request.access.is_district
    if not request.access.has("send" if district else "review"):
        raise PermissionDenied("لا تملك صلاحية المراسلة على هذه المعاملة")
    add_event(sub, "comment", request.user, "district" if district else "section", note)
    sub.save(update_fields=["updated_at"])
    if district:
        _notify_section(sub, f"رسالة من {sub.district.name}")
    else:
        _notify_district(sub, "رسالة من القسم على معاملة")
    return sub


def review_submission(request, pk, action, note="", target_unit=None):
    access, user = request.access, request.user
    access.require("review")
    if access.is_district:
        raise PermissionDenied("المراجعة من اختصاص القسم")
    sub = lock_submission(pk)
    if sub.status not in OPEN:
        raise Conflict(f"صدر قرار سابق في هذه المعاملة: {c.SUB_STATUS_LABELS[sub.status]}", "bad_state")
    if action in ("return", "reject") and len(note) < 3:
        raise ValidationError({"note": "يجب ذكر السبب"})
    if action == "start":
        if sub.status == c.REVIEW:
            raise Conflict(f"المعاملة قيد المراجعة لدى {sub.reviewer_name}", "bad_state")
        sub.status, sub.reviewer_name = c.REVIEW, user.full_name
    elif action in ("return", "reject", "approve"):
        if action == "approve":
            doc = _register_in_section(request, sub, target_unit)
            sub.section_document_id = doc.id
            sub.section_ref = f"{doc.unit.name} / {c.DOC_TYPE_LABELS[doc.doc_type]} / {doc.year} / {doc.serial}"
        sub.status = {"return": c.RETURNED, "reject": c.REJECTED, "approve": c.APPROVED}[action]
        sub.reviewer_name, sub.decision_note, sub.decided_at = user.full_name, note, timezone.now()
        _notify_district(sub, f"معاملتك {c.SUB_STATUS_LABELS[sub.status]}")
    else:
        raise ValidationError({"action": "إجراء غير معروف"})
    sub.save()
    add_event(sub, action, user, "section", note)
    audit(request, f"submission.{action}", f"{sub.number} — {sub.title}", sub, "section", note=note)
    return sub


def _register_in_section(request, sub, target_unit):
    """قيد مستقل في سجلات القسم، أو إصدار جديد إن سبق اعتماد نسخة أقدم من الوثيقة نفسها."""
    access, user = request.access, request.user
    from datetime import date
    fields = dict(sub.data)
    for k in ("doc_date", "received_date"):
        fields[k] = date.fromisoformat(fields[k]) if fields.get(k) else None
    newer = Submission.objects.filter(source_document_id=sub.source_document_id, revision__gt=sub.revision,
                                      status=c.APPROVED).first()
    if newer:
        raise Conflict(f"اعتُمدت نسخة أحدث من هذه الوثيقة بالمعاملة {newer.number}", "newer_approved")
    doc = (Document.objects.select_for_update(of=("self",)).select_related("unit")
           .filter(origin_document_id=sub.source_document_id, is_deleted=False).first())
    if doc:
        access.require("approve", doc.unit_id)
        for k in ("ref_number", "title", "issuer", "doc_date", "summary"):
            setattr(doc, k, fields[k])
        doc.version += 1
        doc.attachments.filter(current=True).update(current=False)
        reason = f"اعتماد تحديث وارد بالمعاملة {sub.number}"
    else:
        if target_unit is None or not target_unit.internal:
            raise ValidationError({"unit": "اختر السجل الداخلي الذي تُقيد فيه الوثيقة"})
        access.require("add", target_unit.id)
        access.require("approve", target_unit.id)
        year = timezone.localdate().year
        fields["received_date"] = timezone.localdate(sub.sent_at)
        doc = Document(unit=target_unit, created_by=user, year=year, origin_unit=sub.district,
                       origin_document_id=sub.source_document_id, version=1,
                       serial=next_number(f"doc:{target_unit.id}:{sub.doc_type}:{year}"), **fields)
        reason = f"قيد معاملة الناحية {sub.number}"
    _index(doc)
    _ensure_ref_free(doc)
    _set_status(doc, c.APPROVED, user)
    try:
        with transaction.atomic():
            doc.save()
    except IntegrityError:
        raise Conflict("الوثيقة مقيدة مسبقاً في سجل لا تملك صلاحية عليه", "duplicate_ref")
    for f in sub.files.all():
        Attachment(document=doc, uploaded_by=user, **files.copy(f, "documents")).save(force_insert=True)
    _write_version(doc, user, reason)
    audit(request, "document.register", f"{doc.ref_number} — {doc.title}", doc, "section", submission=sub.number)
    return doc


def get_unit(value):
    try:
        return Unit.objects.get(pk=uuid.UUID(str(value)))
    except (Unit.DoesNotExist, ValueError):
        raise ValidationError({"unit": "الجهة غير موجودة"})
