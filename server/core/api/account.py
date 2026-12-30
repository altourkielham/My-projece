from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import connection
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .. import constants as c
from ..access import Access
from ..auth import client_ip, locked, open_session
from ..models import LoginAttempt, Notification, Unit, User
from ..services import audit
from ..settings_store import PUBLIC, all_settings, get_setting
from .base import View, paginate

_DUMMY = make_password("timing-equalizer")


def me_data(user):
    a = Access(user)
    units = {u.id: u for u in Unit.objects.all()}
    return {
        "id": str(user.id), "username": user.username, "full_name": user.full_name, "role": user.role,
        "role_label": c.ROLE_LABELS[user.role], "unit": unit_data(user.unit), "side": "district" if a.is_district else "section",
        "perms": sorted(a.perms), "must_change_password": user.must_change_password,
        "units": [{**unit_data(units[u]), "perms": sorted(p & set(c.PERM_LABELS))}
                  for u, p in sorted(a.units.items(), key=lambda x: units[x[0]].order) if "view" in p],
        "site_mode": settings.SITE_MODE,
        "unread": Notification.objects.filter(user=user, read_at=None).count(),
    }


def unit_data(u):
    return {"id": str(u.id), "code": u.code, "kind": u.kind, "name": u.name}


class Info(View):
    authentication_classes = []
    permission_classes = []

    def get(self, request):
        values = all_settings()
        return Response({**{k: values[k] for k in PUBLIC}, "app": "records-management", "api": 1})


class Constants(View):
    allow_password_change = True

    def get(self, request):
        def pairs(items):
            return [{"key": k, "label": v} for k, v in items]
        return Response({"doc_types": pairs(c.DOC_TYPES), "doc_statuses": pairs(c.DOC_STATUSES),
                         "sub_statuses": pairs(c.SUB_STATUSES), "roles": pairs(c.ROLES), "perms": pairs(c.PERMS),
                         "max_upload_mb": settings.MAX_UPLOAD_MB})


class Login(View):
    authentication_classes = []
    permission_classes = []

    def post(self, request):
        from ..access import EMPTY_SCOPE, apply_db_scope
        apply_db_scope(EMPTY_SCOPE)
        username = str(request.data.get("username", "")).strip().lower()[:60]
        password = str(request.data.get("password", ""))[:200]
        ip = client_ip(request)
        # طلبات الدخول للحساب نفسه تُعالج بالتتابع كي لا يُتجاوز حد المحاولات بالتوازي
        with connection.cursor() as cur:
            cur.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 1))", [username])
        if locked(username, ip):
            return Response({"message": f"تم إيقاف الدخول مؤقتاً بسبب تكرار المحاولات الفاشلة. حاول بعد "
                                        f"{get_setting('lockout_minutes')} دقيقة", "code": "locked"}, status=429)
        user = User.objects.select_related("unit").filter(username=username).first()
        ok = check_password(password, user.password if user else _DUMMY)
        if not (user and ok and user.is_active):
            LoginAttempt(username=username, ip=ip).save()
            audit(request._request, "auth.failed", username, username=username, user=None)
            return Response({"message": "اسم المستخدم أو كلمة المرور غير صحيحة", "code": "bad_credentials"}, status=400)
        LoginAttempt.objects.filter(username=username).delete()
        token = open_session(user, request, str(request.data.get("device", "")))
        audit(request, "auth.login", user.username, user, user=user)
        return Response({"token": token, "user": me_data(user)})


class Me(View):
    allow_password_change = True

    def get(self, request):
        return Response(me_data(request.user))


class Logout(View):
    allow_password_change = True

    def post(self, request):
        request.auth.delete()
        audit(request, "auth.logout", request.user.username, request.user)
        return Response({"ok": True})


class ChangePassword(View):
    allow_password_change = True

    def post(self, request):
        user, new = request.user, str(request.data.get("new_password", ""))
        if not user.check_password(str(request.data.get("current_password", ""))):
            raise ValidationError({"current_password": "كلمة المرور الحالية غير صحيحة"})
        if user.check_password(new):
            raise ValidationError({"new_password": "اختر كلمة مرور مختلفة عن الحالية"})
        try:
            validate_password(new, user)
        except DjangoValidationError as e:
            raise ValidationError({"new_password": e.messages[0]})
        user.set_password(new)
        user.must_change_password = False
        user.save()
        user.sessions.exclude(pk=request.auth.pk).delete()
        audit(request, "auth.password", user.username, user)
        return Response({"ok": True})


class Sessions(View):
    def get(self, request):
        return Response({"items": [{
            "id": str(s.id), "device": s.device or "جهاز غير مسمى", "ip": s.ip, "created_at": s.created_at,
            "last_used_at": s.last_used_at, "current": s.pk == request.auth.pk}
            for s in request.user.sessions.filter(expires_at__gt=timezone.now())]})


class SessionDetail(View):
    def delete(self, request, pk):
        get_object_or_404(request.user.sessions, pk=pk).delete()
        audit(request, "auth.session_end", request.user.username, request.user)
        return Response({"ok": True})


def note_data(n):
    return {"id": str(n.id), "title": n.title, "body": n.body, "link_type": n.link_type,
            "link_id": str(n.link_id) if n.link_id else None, "created_at": n.created_at, "read": n.read_at is not None}


class Notifications(View):
    def get(self, request):
        qs = Notification.objects.filter(user=request.user)
        if request.query_params.get("unread") == "1":
            qs = qs.filter(read_at=None)
        return paginate(request, qs, note_data)

    def post(self, request):
        """وسم إشعار واحد (id) أو كل الإشعارات كمقروءة."""
        qs = Notification.objects.filter(user=request.user, read_at=None)
        if request.data.get("id"):
            qs = qs.filter(pk=request.data["id"])
        qs.update(read_at=timezone.now())
        return Response({"unread": Notification.objects.filter(user=request.user, read_at=None).count()})
