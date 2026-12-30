import re

from django.conf import settings
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response

from .. import constants as c, exchange, services, stats
from ..models import AuditLog, BackupJob, PackageLog, PeerKey, SystemSetting, Unit
from ..render import FORMATS, render
from ..settings_store import DEFINITIONS, all_settings, validate
from .account import unit_data
from .base import View, file_response, paginate
from .documents import _date


class Units(View):
    """المكاتب التي يحق للمستخدم رؤيتها فقط مع عدد وثائقها."""

    def get(self, request):
        from django.db.models import Count
        access = request.access
        counts = {r["unit"]: r["n"] for r in stats.visible_documents(access).values("unit").order_by().annotate(n=Count("id"))}
        qs = Unit.objects.all()
        if access.is_district:
            qs = qs.filter(pk=request.user.unit_id)
        elif not access.has("manage_units"):
            allowed = set(access.units_with("view"))
            ids = [u.id for u in qs if u.id in allowed or (u.kind == c.DISTRICT and access.has("review"))]
            qs = qs.filter(id__in=ids)
        return Response({"items": [{
            **unit_data(u), "count": counts.get(u.id) if access.can("view", u.id) else None, "viewable": access.can("view", u.id),
            "renamable": self.renamable(request, u)} for u in qs]})

    @staticmethod
    def renamable(request, unit):
        if not request.access.has("manage_units"):
            return False
        return unit.kind != c.DISTRICT or request.user.role == c.SYSADMIN


class UnitDetail(View):
    def patch(self, request, pk):
        request.access.require("manage_units")
        unit = get_object_or_404(Unit, pk=pk)
        if not Units.renamable(request, unit):
            raise PermissionDenied("تسمية مكاتب النواحي من صلاحية مدير النظام")
        name = re.sub(r"\s+", " ", str(request.data.get("name", ""))).strip()
        if not 2 <= len(name) <= 120:
            raise ValidationError({"name": "أدخل اسماً صحيحاً للمكتب"})
        if Unit.objects.filter(name=name).exclude(pk=unit.pk).exists():
            raise services.Conflict("يوجد مكتب آخر بهذا الاسم", "duplicate_name")
        old, unit.name = unit.name, name
        unit.save(update_fields=["name"])
        for scope in ("section", "system"):
            services.audit(request, "unit.rename", f"{old} ← {name}", unit, scope, old=old, new=name)
        return Response(unit_data(unit))


class Dashboard(View):
    def get(self, request):
        return Response(stats.dashboard(request.access))


class Statistics(View):
    def params(self, request):
        p, access = request.query_params, request.access
        period = p.get("period", "monthly")
        if period not in stats.PERIODS:
            raise ValidationError({"period": "نوع الفترة غير صحيح"})
        start, end = stats.period_range(period, _date(p, "anchor") or timezone.localdate(), _date(p, "from"), _date(p, "to"))
        if not start or not end or start > end:
            raise ValidationError({"from": "حدد فترة صحيحة"})
        unit = services.get_unit(p["unit"]) if p.get("unit") else None
        if unit and not access.can("view", unit.id):
            raise PermissionDenied("لا تملك صلاحية الاطلاع على هذا المكتب")
        district = services.get_unit(p["district"]) if p.get("district") else None
        if district and access.is_district and district.id != request.user.unit_id:
            raise PermissionDenied("لا تملك صلاحية الاطلاع على هذه الناحية")
        doc_type = p.get("doc_type") or None
        if doc_type and doc_type not in c.DOC_TYPE_LABELS:
            raise ValidationError({"doc_type": "نوع غير معروف"})
        return dict(period=period, start=start, end=end, unit=unit, district=district, doc_type=doc_type,
                    basis=p.get("basis", "entry"), compare=p.get("compare") == "1")

    def get(self, request):
        request.access.require("view")
        return Response(stats.build(request.access, **self.params(request)))


class StatisticsExport(Statistics):
    def get(self, request):
        request.access.require("export")
        fmt = request.query_params.get("format_type", "pdf")
        if fmt not in FORMATS:
            raise ValidationError({"format_type": "صيغة غير مدعومة"})
        result = stats.build(request.access, **self.params(request))
        scope = str(request.user.unit_id) if request.access.is_district else "section"
        services.audit(request, "statistics.export", f"{result['entity']} {result['from']} – {result['to']}", scope=scope, format=fmt)
        return file_response(render(stats.to_report(result), fmt), f"statistics-{result['from']}-{result['to']}.{fmt}", FORMATS[fmt])


ACTION_LABELS = {
    "auth.login": "تسجيل دخول", "auth.failed": "محاولة دخول فاشلة", "auth.logout": "تسجيل خروج",
    "auth.password": "تغيير كلمة المرور", "auth.session_end": "إنهاء جلسة",
    "user.create": "إنشاء مستخدم", "user.update": "تعديل مستخدم", "user.password_reset": "إعادة تعيين كلمة مرور",
    "user.admin_reset": "استعادة حساب مدير النظام", "unit.rename": "تغيير اسم مكتب", "settings.update": "تعديل الإعدادات",
    "backup.request": "طلب نسخة احتياطية", "backup.create": "تنفيذ نسخة احتياطية", "backup.restore": "استعادة نسخة احتياطية",
    "document.create": "إضافة وثيقة", "document.update": "تعديل وثيقة", "document.submit": "إرسال للمراجعة",
    "document.approve": "اعتماد وثيقة", "document.return": "إعادة وثيقة", "document.reject": "رفض وثيقة",
    "document.archive": "أرشفة وثيقة", "document.unarchive": "إخراج من الأرشيف", "document.delete": "حذف إداري لوثيقة",
    "document.print": "طباعة وثيقة", "document.export": "تصدير كشف", "document.register": "قيد وثيقة واردة من ناحية",
    "attachment.download": "تنزيل مرفق", "attachment.print": "طباعة مرفق", "attachment.text_review": "مراجعة نص مستخرج",
    "submission.create": "إنشاء معاملة", "submission.send": "إرسال معاملة", "submission.start": "بدء مراجعة معاملة",
    "submission.approve": "اعتماد معاملة", "submission.return": "إعادة معاملة", "submission.reject": "رفض معاملة",
    "submission.download": "تنزيل ملف معاملة", "statistics.export": "تصدير إحصائية",
    "exchange.key": "تسجيل مفتاح تبادل", "exchange.export": "تصدير حزمة", "exchange.import": "استيراد حزمة",
}


class Audit(View):
    def get(self, request):
        request.access.require("view_audit")
        p = request.query_params
        qs = AuditLog.objects.filter(scope__in=request.access.audit_scopes)
        if p.get("action"):
            qs = qs.filter(action__startswith=p["action"])
        if p.get("user"):
            qs = qs.filter(full_name__icontains=p["user"])
        if p.get("object"):
            qs = qs.filter(object_id=p["object"])
        if v := _date(p, "date_from"):
            qs = qs.filter(at__date__gte=v)
        if v := _date(p, "date_to"):
            qs = qs.filter(at__date__lte=v)
        return paginate(request, qs, lambda a: {
            "id": str(a.id), "at": a.at, "user": a.full_name or a.username or "النظام", "username": a.username,
            "action": a.action, "action_label": ACTION_LABELS.get(a.action, a.action), "label": a.label, "ip": a.ip,
            "note": a.details.get("note") or a.details.get("reason") or ""}, 50)


class Settings(View):
    def get(self, request):
        request.access.require("manage_system")
        values = all_settings()
        return Response({"items": [{"key": k, "label": d[1], "value": str(values[k]), "numeric": isinstance(d[0], int),
                                    "min": d[2], "max": d[3]} for k, d in DEFINITIONS.items()]})

    def patch(self, request):
        request.access.require("manage_system")
        changed = {}
        for key, value in request.data.items():
            if key not in DEFINITIONS:
                raise ValidationError({key: "إعداد غير معروف"})
            try:
                changed[key] = validate(key, value)
            except ValueError as e:
                raise ValidationError({key: str(e)})
        for key, value in changed.items():
            SystemSetting.objects.update_or_create(key=key, defaults={"value": value})
        services.audit(request, "settings.update", "، ".join(DEFINITIONS[k][1] for k in changed), values=changed)
        return self.get(request)


class Backups(View):
    def get(self, request):
        request.access.require("manage_system")
        return paginate(request, BackupJob.objects.all(), lambda b: {
            "id": str(b.id), "kind": "مجدولة" if b.kind == "scheduled" else "يدوية", "status": b.status,
            "status_label": b.get_status_display(), "filename": b.filename, "size": b.size, "verified": b.verified,
            "error": b.error, "requested_by": b.requested_by, "created_at": b.created_at, "finished_at": b.finished_at})

    def post(self, request):
        request.access.require("manage_system")
        if BackupJob.objects.filter(status__in=["requested", "running"]).exists():
            raise services.Conflict("توجد نسخة احتياطية قيد التنفيذ", "busy")
        BackupJob(requested_by=request.user.full_name).save(force_insert=True)
        services.audit(request, "backup.request", "نسخة احتياطية يدوية")
        return Response({"ok": True}, status=201)


class Exchange(View):
    def get(self, request):
        access = request.access
        if not access.has("manage_system"):
            access.require("exchange")
        own, central = exchange.public_key(), settings.SITE_MODE == "CENTRAL"
        peers = {p.unit_id: p for p in PeerKey.objects.all()}
        units = Unit.objects.filter(kind=c.DISTRICT) if central else Unit.objects.filter(code=c.SECTION_CODE)
        if central and access.is_district:
            units = units.none()
        return Response({
            "site_mode": settings.SITE_MODE, "site_code": exchange.site_code(), "public_key": own,
            "fingerprint": exchange.fingerprint(own), "can_manage_keys": access.has("manage_system"),
            "can_exchange": access.has("exchange") and access.is_district != central,
            "peers": [{**unit_data(u), "registered": u.id in peers,
                       "fingerprint": exchange.fingerprint(peers[u.id].public_key) if u.id in peers else None} for u in units],
            "log": [] if not access.has("exchange") or (central and access.is_district) else [
                {"id": str(x.id), "direction": x.direction, "peer": x.peer.name, "kind": x.kind, "items": x.items,
                 "user": x.user_name, "at": x.at} for x in PackageLog.objects.select_related("peer")[:30]]})


class ExchangeKey(View):
    def post(self, request):
        request.access.require("manage_system")
        peer = exchange.register_peer(request, str(request.data.get("key", "")))
        return Response({"unit": peer.unit.name, "fingerprint": exchange.fingerprint(peer.public_key)})


class ExchangeExport(View):
    def post(self, request):
        stamp = timezone.localtime().strftime("%Y%m%d-%H%M")
        if settings.SITE_MODE == "DISTRICT":
            blob, count, left = exchange.export_submissions(request, bool(request.data.get("include_previous")))
            name = f"{exchange.site_code()}-to-SEC-{stamp}.rmpkg"
        else:
            district = services.get_unit(request.data.get("district"))
            if district.kind != c.DISTRICT:
                raise ValidationError({"district": "اختر الناحية"})
            blob, count = exchange.export_responses(request, district)
            left, name = 0, f"SEC-to-{district.code}-{stamp}.rmpkg"
        r = file_response(blob, name, "application/octet-stream")
        r["X-Items"], r["X-Remaining"] = str(count), str(left)
        return r


class ExchangeImport(View):
    parser_classes = [MultiPartParser]

    def post(self, request):
        f = request.FILES.get("file")
        if not f:
            raise ValidationError({"file": "اختر ملف الحزمة"})
        if f.size > exchange.MAX_PACKAGE * 1.3:
            raise ValidationError({"file": "حجم الحزمة كبير جداً"})
        return Response(exchange.import_package(request, f.read()))
