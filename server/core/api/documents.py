import re
import uuid

from django.db.models import Count, Exists, OuterRef, Q, Subquery
from django.http import Http404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from .. import constants as c, files, services, stats
from ..models import Attachment, Document, Submission, Unit
from ..render import FORMATS, Report, Table, render
from ..settings_store import get_setting
from ..textutil import digits, normalize
from .account import unit_data
from .base import View, file_response, paginate


class DateField(serializers.DateField):
    def to_internal_value(self, value):
        return super().to_internal_value(digits(value) if isinstance(value, str) else value)


class DocumentInput(serializers.Serializer):
    doc_type = serializers.ChoiceField(c.DOC_TYPES, error_messages={"required": "اختر نوع الوثيقة"})
    ref_number = serializers.CharField(max_length=80, allow_blank=True, default="")
    title = serializers.CharField(max_length=300, error_messages={"blank": "عنوان الوثيقة مطلوب", "required": "عنوان الوثيقة مطلوب"})
    issuer = serializers.CharField(max_length=200, error_messages={"blank": "الجهة المنشئة مطلوبة", "required": "الجهة المنشئة مطلوبة"})
    doc_date = DateField(error_messages={"required": "تاريخ الوثيقة مطلوب", "invalid": "صيغة التاريخ غير صحيحة"})
    received_date = DateField(allow_null=True, default=None)
    summary = serializers.CharField(allow_blank=True, default="", max_length=20000)
    notes = serializers.CharField(allow_blank=True, default="", max_length=20000)

    def validate(self, d):
        today = timezone.localdate()
        if d.get("doc_date") and d["doc_date"] > today:
            raise serializers.ValidationError({"doc_date": "تاريخ الوثيقة لا يمكن أن يكون في المستقبل"})
        if d.get("received_date"):
            if d["received_date"] > today:
                raise serializers.ValidationError({"received_date": "تاريخ الورود لا يمكن أن يكون في المستقبل"})
            if d.get("doc_date") and d["received_date"] < d["doc_date"]:
                raise serializers.ValidationError({"received_date": "تاريخ الورود لا يسبق تاريخ الوثيقة"})
        return d


def attachment_data(a, with_text=False):
    d = {"id": str(a.id), "name": a.name, "ext": a.ext, "size": a.size, "sha256": a.sha256,
         "uploaded_at": a.uploaded_at, "uploaded_by": a.uploaded_by.full_name,
         "ocr_status": a.ocr_status, "ocr_label": a.get_ocr_status_display(), "current": a.current}
    if with_text:
        d["text"] = a.text
    return d


def doc_row(d):
    return {
        "id": str(d.id), "serial": d.serial, "year": d.year, "ref_number": d.ref_number, "title": d.title,
        "doc_type": d.doc_type, "doc_type_label": c.DOC_TYPE_LABELS[d.doc_type], "unit": unit_data(d.unit),
        "issuer": d.issuer, "doc_date": d.doc_date, "received_date": d.received_date, "status": d.status,
        "status_label": c.DOC_STATUS_LABELS[d.status], "is_archived": d.is_archived, "version": d.version,
        "origin": d.origin_unit.name if d.origin_unit else None, "created_at": d.created_at,
        "created_by": d.created_by.full_name, "attachments_count": getattr(d, "n_files", None),
        "exchange_status": getattr(d, "exchange", None),
        "exchange_label": c.SUB_STATUS_LABELS.get(getattr(d, "exchange", None)),
    }


def base_qs(access, perm="view"):
    last = Submission.objects.filter(source_document_id=OuterRef("pk")).order_by("-revision").values("status")[:1]
    return (stats.visible_documents(access, perm).select_related("unit", "origin_unit", "created_by")
            .annotate(n_files=Count("attachments", filter=Q(attachments__current=True)), exchange=Subquery(last)))


def _date(p, key):
    if not p.get(key):
        return None
    return DateField().run_validation(p[key])


def _unit(access, value):
    """لا يُقبل إلا مكتب ضمن نطاق المستخدم."""
    unit = services.get_unit(value)
    if not access.can("view", unit.id):
        raise PermissionDenied("لا تملك صلاحية الاطلاع على هذا المكتب")
    return unit


def filtered(request, perm="view"):
    p, qs = request.query_params, base_qs(request.access, perm)
    for key in ("doc_type", "status"):
        if p.get(key):
            qs = qs.filter(**{f"{key}__in": p[key].split(",")})
    if p.get("unit"):
        qs = qs.filter(unit=_unit(request.access, p["unit"]))
    if p.get("district"):
        d = services.get_unit(p["district"])
        qs = qs.filter(Q(origin_unit=d) | Q(unit=d))
    if p.get("archived") in ("0", "1"):
        qs = qs.filter(is_archived=p["archived"] == "1")
    if p.get("year"):
        if not re.fullmatch(r"\d{4}", digits(p["year"])):
            raise ValidationError({"year": "السنة غير صحيحة"})
        qs = qs.filter(doc_date__year=int(digits(p["year"])))
    for key, look in (("date_from", "doc_date__gte"), ("date_to", "doc_date__lte"),
                      ("received_from", "received_date__gte"), ("received_to", "received_date__lte")):
        if v := _date(p, key):
            qs = qs.filter(**{look: v})
    if p.get("ref"):
        from ..textutil import normalize_ref
        qs = qs.filter(ref_norm__contains=normalize_ref(p["ref"]))
    if p.get("issuer"):
        qs = qs.filter(issuer_norm__contains=normalize(p["issuer"]))
    if p.get("retention") == "1":
        # الوثائق التي تجاوزت مدة الاحتفاظ وتنتظر قراراً إدارياً؛ لا حذف تلقائي
        limit = timezone.localdate().year - get_setting("retention_years")
        qs = qs.filter(is_archived=True, doc_date__year__lt=limit)
    for word in normalize(p.get("q", "")).split()[:8]:
        cond = Q(search_text__contains=word)
        if p.get("in_files", "1") == "1":
            cond |= Q(Exists(Attachment.objects.filter(document=OuterRef("pk"), current=True, text_norm__contains=word)))
        qs = qs.filter(cond)
    order = {"oldest": ("created_at", "id"), "doc_date": ("-doc_date", "-id"), "serial": ("-year", "-serial")}
    return qs.order_by(*order.get(p.get("order"), ("-created_at", "-id")))


def get_doc(access, pk):
    d = base_qs(access).filter(pk=pk).first()
    if not d:
        raise Http404
    return d


def doc_full(access, d):
    user_names = {"approved_by": d.approved_by, "archived_by": d.archived_by}
    perms = access.units.get(d.unit_id, set())
    subs = Submission.objects.filter(source_document_id=d.id) if access.is_district else Submission.objects.none()
    source = (Submission.objects.filter(source_document_id=d.origin_document_id).order_by("-revision")
              if d.origin_document_id else [])
    return {
        **doc_row(d), "summary": d.summary, "notes": d.notes, "status_note": d.status_note, "updated_at": d.updated_at,
        "approved_at": d.approved_at, "archived_at": d.archived_at,
        **{k: v.full_name if v else None for k, v in user_names.items()},
        "attachments": [attachment_data(a) for a in d.attachments.filter(current=True).select_related("uploaded_by")],
        "versions": [{"number": v.number, "reason": v.reason, "created_at": v.created_at, "created_by": v.created_by.full_name}
                     for v in d.versions.select_related("created_by")],
        "submissions": [{"id": str(s.id), "number": s.number, "status": s.status, "status_label": c.SUB_STATUS_LABELS[s.status],
                         "revision": s.revision, "source_version": s.source_version, "created_at": s.created_at}
                        for s in [*subs, *source]],
        "actions": actions(access, d, perms),
    }


def actions(access, d, perms):
    """الإجراءات المتاحة فعلياً؛ تُستخدم للعرض فقط ويعيد الخادم التحقق عند التنفيذ."""
    out = []
    approver, st = "approve" in perms, d.status
    if "edit" in perms and (approver or st in (c.DRAFT, c.RETURNED, c.REJECTED)) and (
            not d.is_archived or "manage_archive" in perms):
        out.append("edit")
    if perms & {"edit", "add"} and st in (c.DRAFT, c.RETURNED):
        out.append("submit")
    if approver and st in (c.DRAFT, c.REVIEW, c.RETURNED):
        out.append("approve")
    if approver and st == c.REVIEW:
        out += ["return", "reject"]
    if "manage_archive" in perms and st == c.APPROVED:
        out.append("unarchive" if d.is_archived else "archive")
    if (("delete_approved" in perms) if st == c.APPROVED or d.is_archived
            else (approver or (st == c.DRAFT and d.created_by_id == access.user.id))):
        out.append("delete")
    if access.is_district and "send" in perms and st in (c.REVIEW, c.APPROVED, c.RETURNED):
        out.append("send")
    return out + sorted(perms & {"print", "download"})


def _ids(value):
    if not isinstance(value, list) or len(value) > 50:
        raise ValidationError({"attachments": "قائمة المرفقات غير صالحة"})
    try:
        return [uuid.UUID(str(v)) for v in value]
    except ValueError:
        raise ValidationError({"attachments": "معرف مرفق غير صالح"})


class Documents(View):
    def get(self, request):
        return paginate(request, filtered(request), doc_row)

    def post(self, request):
        s = DocumentInput(data=request.data)
        s.is_valid(raise_exception=True)
        status = request.data.get("status", c.DRAFT)
        if status not in (c.DRAFT, c.REVIEW, c.APPROVED):
            raise ValidationError({"status": "حالة غير مسموحة"})
        try:
            doc_id = uuid.UUID(str(request.data["id"])) if request.data.get("id") else None
        except ValueError:
            raise ValidationError({"id": "معرف غير صالح"})
        unit = services.get_unit(request.data.get("unit"))
        d = services.create_document(request, {**s.validated_data, "unit": unit},
                                     _ids(request.data.get("attachments", [])), status, doc_id)
        return Response(doc_full(request.access, get_doc(request.access, d.id)), status=201)


class DocumentDetail(View):
    def get(self, request, pk):
        return Response(doc_full(request.access, get_doc(request.access, pk)))

    def patch(self, request, pk):
        get_doc(request.access, pk)
        s = DocumentInput(data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        ids = _ids(request.data["attachments"]) if "attachments" in request.data else None
        sent = {k: v for k, v in s.validated_data.items() if k in request.data}
        services.update_document(request, pk, sent, ids, request.data.get("base_version"),
                                 str(request.data.get("reason", "")).strip())
        return Response(doc_full(request.access, get_doc(request.access, pk)))


class DocumentAction(View):
    def post(self, request, pk, action):
        get_doc(request.access, pk)
        services.document_action(request, pk, action, str(request.data.get("note", "")).strip())
        if action == "delete":
            return Response({"deleted": True})
        return Response(doc_full(request.access, get_doc(request.access, pk)))


class DocumentVersion(View):
    def get(self, request, pk, number):
        d = get_doc(request.access, pk)
        v = d.versions.select_related("created_by").filter(number=number).first()
        if not v:
            raise Http404
        found = Attachment.objects.filter(document=d, id__in=v.attachment_ids).select_related("uploaded_by")
        return Response({"number": v.number, "reason": v.reason, "created_at": v.created_at,
                         "created_by": v.created_by.full_name,
                         "data": {**v.data, "doc_type_label": c.DOC_TYPE_LABELS[v.data["doc_type"]]},
                         "attachments": [attachment_data(a) for a in found]})


class DocumentPrint(View):
    """بطاقة الوثيقة الجاهزة للطباعة."""

    def get(self, request, pk):
        d = get_doc(request.access, pk)
        request.access.require("print", d.unit_id)
        full = doc_full(request.access, d)
        report = Report("بطاقة وثيقة", [
            ("الرقم المرجعي", d.ref_number), ("الرقم التسلسلي", f"{d.serial} / {d.year}"), ("العنوان", d.title),
            ("نوع الوثيقة", full["doc_type_label"]), ("المكتب", d.unit.name), ("الجهة المنشئة", d.issuer),
            ("الناحية المرسلة", full["origin"] or "—"), ("تاريخ الوثيقة", d.doc_date),
            ("تاريخ الورود", d.received_date or "—"), ("الحالة", full["status_label"] + (" – مؤرشفة" if d.is_archived else "")),
            ("الإصدار", d.version), ("أدخلها", d.created_by.full_name),
            ("تاريخ الإدخال", timezone.localtime(d.created_at).strftime("%Y-%m-%d %H:%M")),
            ("الملخص", d.summary or "—"), ("ملاحظات إدارية", d.notes or "—")], [
            Table("المرفقات", ["اسم الملف", "الحجم (ك.ب)", "أرفقه"],
                  [[a["name"], max(a["size"] // 1024, 1), a["uploaded_by"]] for a in full["attachments"]]),
            Table("الإصدارات", ["الإصدار", "التاريخ", "المستخدم", "السبب"],
                  [[v["number"], timezone.localtime(v["created_at"]).strftime("%Y-%m-%d %H:%M"), v["created_by"], v["reason"]]
                   for v in full["versions"]])])
        services.audit(request, "document.print", f"{d.ref_number} — {d.title}", d, services.scope_of(d.unit))
        return file_response(render(report, "pdf"), f"document-{d.serial}-{d.year}.pdf", FORMATS["pdf"])


class DocumentExport(View):
    """تصدير نتائج السجل الحالي بنفس عوامل التصفية."""

    def get(self, request):
        request.access.require("export")
        fmt = request.query_params.get("format_type", "xlsx")
        if fmt not in FORMATS:
            raise ValidationError({"format_type": "صيغة غير مدعومة"})
        docs = list(filtered(request, "export")[:5001])
        if len(docs) > 5000:
            raise ValidationError({"detail": "النتائج تتجاوز 5000 وثيقة، ضيّق نطاق البحث"})
        report = Report("كشف الوثائق", [("عدد الوثائق", len(docs)),
                                        ("تاريخ الإصدار", timezone.localtime().strftime("%Y-%m-%d %H:%M"))], [
            Table("الوثائق", ["م", "الرقم المرجعي", "العنوان", "النوع", "المكتب", "الجهة المنشئة", "تاريخ الوثيقة", "الحالة"],
                  [[f"{d.serial}/{d.year}", d.ref_number, d.title, c.DOC_TYPE_LABELS[d.doc_type], d.unit.name, d.issuer,
                    d.doc_date.isoformat(), c.DOC_STATUS_LABELS[d.status]] for d in docs])], landscape=True)
        scope = str(request.user.unit_id) if request.access.is_district else "section"
        services.audit(request, "document.export", f"تصدير كشف ({len(docs)} وثيقة)", scope=scope, format=fmt)
        return file_response(render(report, fmt), f"documents.{fmt}", FORMATS[fmt])


# ---------- المرفقات ----------
class Upload(View):
    parser_classes = [MultiPartParser]

    def post(self, request):
        access = request.access
        if not access.units_with("add") and not access.units_with("edit"):
            raise PermissionDenied("لا تملك صلاحية إضافة المرفقات")
        f = request.FILES.get("file")
        if not f:
            raise ValidationError({"file": "لم يصل أي ملف"})
        stored = files.store(f.name, f.chunks(), "documents")
        a = Attachment(uploaded_by=request.user, **stored)
        a.save(force_insert=True)
        # تنبيه عن ملف مطابق ضمن ما يحق للمستخدم رؤيته فقط
        same = (Attachment.objects.filter(sha256=a.sha256, document__is_deleted=False,
                                          document__unit__in=access.units_with("view"))
                .select_related("document").order_by("document_id").distinct("document_id")[:5])
        return Response({**attachment_data(a), "duplicates": [
            {"document_id": str(x.document_id), "ref_number": x.document.ref_number, "title": x.document.title}
            for x in same]}, status=201)


def get_attachment(request, pk, perm="view"):
    a = Attachment.objects.select_related("document__unit", "uploaded_by").filter(pk=pk).first()
    if not a:
        raise Http404
    if a.document is None:
        if a.uploaded_by_id != request.user.id:
            raise Http404
    else:
        if a.document.is_deleted or not request.access.can("view", a.document.unit_id):
            raise Http404
        request.access.require(perm, a.document.unit_id)
    return a


class AttachmentDetail(View):
    def get(self, request, pk):
        return Response(attachment_data(get_attachment(request, pk), True))

    def patch(self, request, pk):
        """اعتماد المستخدم للنص المستخرج بعد مراجعته."""
        a = get_attachment(request, pk, "edit")
        if a.document is None:
            raise ValidationError({"detail": "احفظ الوثيقة أولاً"})
        a.text = str(request.data.get("text", ""))[:500_000].replace("\x00", "")
        a.text_norm, a.ocr_status, a.text_reviewed_by = normalize(a.text), "reviewed", request.user
        a.save(update_fields=["text", "text_norm", "ocr_status", "text_reviewed_by"])
        services.audit(request, "attachment.text_review", a.name, a, services.scope_of(a.document.unit))
        return Response(attachment_data(a, True))

    def delete(self, request, pk):
        """إلغاء ملف رُفع ولم يُحفظ ضمن وثيقة."""
        a = get_attachment(request, pk)
        if a.document is not None:
            raise PermissionDenied("لا يمكن حذف مرفق محفوظ؛ عدّل الوثيقة لإزالته من الإصدار الجديد")
        files.discard(a)
        a.delete()
        return Response({"ok": True})


class AttachmentPages(View):
    def get(self, request, pk):
        return Response({"pages": files.page_count(get_attachment(request, pk))})


class AttachmentPage(View):
    def get(self, request, pk, number):
        path = files.page_image(get_attachment(request, pk), number)
        return file_response(path.read_bytes(), f"{number}.jpg", "image/jpeg", inline=True)


class AttachmentFile(View):
    """الملف الأصلي (تنزيل) أو نسخة PDF منه (طباعة)."""
    mode = "download"

    def get(self, request, pk):
        a = get_attachment(request, pk, self.mode)
        if self.mode == "download":
            data, name, mime = files.full_path(a.path).read_bytes(), a.name, files.MIME[a.ext]
        else:
            data, name, mime = files.as_pdf(a).read_bytes(), a.name.rsplit(".", 1)[0] + ".pdf", "application/pdf"
        if a.document:
            services.audit(request, f"attachment.{self.mode}", f"{a.document.ref_number} — {a.name}", a,
                           services.scope_of(a.document.unit))
        return file_response(data, name, mime)


class Registers(View):
    """ملخص السجلات العشرة لمكتب محدد، أو لكل نطاق المستخدم."""

    def get(self, request):
        qs = stats.visible_documents(request.access)
        if request.query_params.get("unit"):
            qs = qs.filter(unit=_unit(request.access, request.query_params["unit"]))
        counts = {r["doc_type"]: r["n"] for r in qs.values("doc_type").order_by().annotate(n=Count("id"))}
        total = qs.aggregate(archive=Count("id", filter=Q(is_archived=True)), review=Count("id", filter=Q(status=c.REVIEW)))
        items = [{"key": k, "label": f"سجل {label}", "count": counts.get(k, 0)} for k, label in c.DOC_TYPES]
        items += [{"key": "archive", "label": "سجل الأرشيف", "count": total["archive"]},
                  {"key": "review", "label": "سجل الوثائق قيد المراجعة", "count": total["review"]}]
        return Response({"items": items})


class Archive(View):
    """تصنيف الأرشيف حسب السنة والنوع والمكتب والناحية."""

    def get(self, request):
        from django.db.models.functions import ExtractYear
        qs = stats.visible_documents(request.access).filter(is_archived=True)
        names = {u.id: u.name for u in Unit.objects.all()}

        def group(key, label):
            return [{"key": str(r[key]), "label": label(r[key]), "count": r["n"]}
                    for r in qs.values(key).order_by(key).annotate(n=Count("id")) if r[key] is not None]
        years = qs.annotate(y=ExtractYear("doc_date")).values("y").order_by("-y").annotate(n=Count("id"))
        limit = timezone.localdate().year - get_setting("retention_years")
        return Response({
            "total": qs.count(), "years": [{"key": str(r["y"]), "label": str(r["y"]), "count": r["n"]} for r in years],
            "types": group("doc_type", c.DOC_TYPE_LABELS.get), "units": group("unit", names.get),
            "districts": group("origin_unit", names.get),
            "retention_years": get_setting("retention_years"), "retention_due": qs.filter(doc_date__year__lt=limit).count()})
