import re
import secrets
import string

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.http import Http404
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from .. import constants as c
from ..access import allowed_perms, role_perms
from ..models import LoginAttempt, Unit, UnitGrant, User
from ..services import Conflict, audit, get_unit, scope_of
from .account import unit_data
from .base import View, paginate


def temp_password():
    alphabet = "".join(x for x in string.ascii_letters + string.digits if x not in "0O1lI")
    return "".join(secrets.choice(alphabet) for _ in range(12))


def user_data(u):
    return {
        "id": str(u.id), "username": u.username, "full_name": u.full_name, "role": u.role,
        "role_label": c.ROLE_LABELS[u.role], "unit": unit_data(u.unit), "is_active": u.is_active,
        "must_change_password": u.must_change_password,
        "perms": sorted(role_perms(u.role, u.extra_perms, u.denied_perms)),
        "role_perms": sorted(c.ROLE_PERMS[u.role]), "allowed_perms": sorted(allowed_perms(u.role)),
        "grants": [{"unit": str(g.unit_id), "unit_name": g.unit.name, "perms": g.perms} for g in u.grants.all()],
    }


def manageable(actor):
    """المستخدمون الواقعون ضمن نطاق إدارة هذا المستخدم."""
    qs = User.objects.select_related("unit").prefetch_related("grants__unit").filter(role__in=c.MANAGEABLE_ROLES.get(actor.role, []))
    if actor.role in (c.OFFICE_HEAD, c.DISTRICT_MANAGER):
        qs = qs.filter(unit=actor.unit)
    elif actor.role == c.SECTION_MANAGER:
        qs = qs.exclude(unit__kind=c.DISTRICT)
    return qs


def check_target(request, role, unit):
    actor = request.user
    if role not in c.MANAGEABLE_ROLES.get(actor.role, []):
        raise PermissionDenied("لا يمكنك إدارة حسابات بهذا الدور")
    if c.ROLE_UNIT_KIND[role] != unit.kind:
        raise ValidationError({"unit": "الدور المختار لا يناسب هذه الجهة"})
    if actor.role in (c.OFFICE_HEAD, c.DISTRICT_MANAGER) and unit.id != actor.unit_id:
        raise PermissionDenied("يمكنك إدارة مستخدمي مكتبك فقط")
    if settings.SITE_MODE == "DISTRICT" and unit.kind == c.DISTRICT and unit.code != settings.SITE_UNIT_CODE:
        raise ValidationError({"unit": "هذا الخادم مخصص لناحية واحدة"})


def split_perms(request, role, wanted, current=frozenset()):
    """تحويل قائمة الصلاحيات الفعلية إلى فروق عن الدور، مع منع منح ما لا يملكه المانح."""
    wanted = set(wanted)
    if wanted - allowed_perms(role):
        raise ValidationError({"perms": "الصلاحيات المختارة لا تناسب هذا الدور"})
    base = set(c.ROLE_PERMS[role])
    if request.user.role != c.SYSADMIN:
        illegal = wanted - base - set(current) - request.access.perms
        if illegal:
            raise PermissionDenied("لا يمكنك منح صلاحية لا تملكها: " + "، ".join(c.PERM_LABELS[p] for p in illegal))
    return sorted(wanted - base), sorted(base - wanted)


class Users(View):
    def get(self, request):
        request.access.require("manage_users")
        q, p = manageable(request.user), request.query_params
        if p.get("q"):
            q = q.filter(Q(full_name__icontains=p["q"]) | Q(username__icontains=p["q"]))
        if p.get("unit"):
            q = q.filter(unit=get_unit(p["unit"]))
        return paginate(request, q, user_data, 50)

    def post(self, request):
        request.access.require("manage_users")
        d = request.data
        username, full_name, role = str(d.get("username", "")).strip().lower(), str(d.get("full_name", "")).strip(), d.get("role")
        if not re.fullmatch(r"[a-z0-9._-]{3,40}", username):
            raise ValidationError({"username": "اسم المستخدم: 3 أحرف إنجليزية أو أرقام على الأقل دون مسافات"})
        if not 3 <= len(full_name) <= 120:
            raise ValidationError({"full_name": "أدخل الاسم الكامل"})
        if role not in c.ROLE_LABELS:
            raise ValidationError({"role": "اختر الدور"})
        unit = get_unit(d.get("unit"))
        check_target(request, role, unit)
        if User.objects.filter(username=username).exists():
            raise Conflict("اسم المستخدم مستخدم سابقاً", "duplicate_username")
        extra, denied = split_perms(request, role, d.get("perms") or c.ROLE_PERMS[role])
        password = temp_password()
        with transaction.atomic():
            u = User.objects.create_user(username, password, full_name=full_name, role=role, unit=unit,
                                         extra_perms=extra, denied_perms=denied, created_by=request.user)
        self.log(request, "user.create", u, role=role, unit=unit.name)
        return Response({"user": user_data(u), "temporary_password": password}, status=201)

    @staticmethod
    def log(request, action, u, **details):
        # عمليات الحسابات تظهر لمدير النظام ولمدير الجهة المعنية
        label = f"{u.full_name} ({u.username})"
        audit(request, action, label, u, "system", **details)
        audit(request, action, label, u, scope_of(u.unit), **details)


class UserDetail(View):
    def _get(self, request, pk):
        request.access.require("manage_users")
        u = manageable(request.user).filter(pk=pk).first()
        if not u:
            raise Http404
        if u.pk == request.user.pk:
            raise PermissionDenied("لا يمكنك تعديل صلاحيات حسابك بنفسك")
        return u

    def get(self, request, pk):
        return Response(user_data(self._get(request, pk)))

    def patch(self, request, pk):
        u, d = self._get(request, pk), request.data
        current = role_perms(u.role, u.extra_perms, u.denied_perms)
        role = d.get("role", u.role)
        if role not in c.ROLE_LABELS:
            raise ValidationError({"role": "دور غير معروف"})
        unit = get_unit(d["unit"]) if d.get("unit") else u.unit
        if role != u.role or unit.id != u.unit_id:
            check_target(request, role, unit)
            if c.ROLE_UNIT_KIND[role] == c.DISTRICT or c.ROLE_UNIT_KIND[u.role] == c.DISTRICT:
                if unit.id != u.unit_id:
                    raise ValidationError({"unit": "لا يُنقل الحساب من ناحية أو إليها؛ أوقفه وأنشئ حساباً جديداً"})
        if "full_name" in d:
            u.full_name = str(d["full_name"]).strip()[:120] or u.full_name
        if "perms" in d or role != u.role:
            u.extra_perms, u.denied_perms = split_perms(request, role, d.get("perms", c.ROLE_PERMS[role]), current)
        u.role, u.unit = role, unit
        if "is_active" in d:
            u.is_active = bool(d["is_active"])
        u.save()
        if not u.is_active:
            u.sessions.all().delete()
        if "grants" in d:
            self._grants(request, u, d["grants"])
        Users.log(request, "user.update", u, fields=sorted(d.keys()), active=u.is_active)
        return Response(user_data(manageable(request.user).get(pk=u.pk)))

    @staticmethod
    def _grants(request, u, grants):
        """منح الاطلاع أو العمل على سجلات مكاتب أخرى داخل القسم."""
        if request.user.role != c.SECTION_MANAGER:
            raise PermissionDenied("منح الوصول بين المكاتب من صلاحية مدير القسم")
        rows = []
        for g in grants:
            unit, perms = get_unit(g.get("unit")), set(g.get("perms", []))
            if unit.kind == c.DISTRICT or not u.unit.internal:
                raise PermissionDenied("لا يجوز منح صلاحيات بين النواحي والقسم")
            if perms - set(c.GRANTABLE):
                raise ValidationError({"grants": "صلاحية غير قابلة للمنح"})
            if perms and unit.id != u.unit_id:
                rows.append(UnitGrant(user=u, unit=unit, perms=sorted(perms | {"view"}), granted_by=request.user))
        u.grants.all().delete()
        UnitGrant.objects.bulk_create(rows)


class UserPassword(UserDetail):
    def post(self, request, pk):
        """كلمة مرور مؤقتة جديدة مع إلغاء القفل وإنهاء الجلسات."""
        u, password = self._get(request, pk), temp_password()
        u.set_password(password)
        u.must_change_password = True
        u.save()
        u.sessions.all().delete()
        LoginAttempt.objects.filter(username=u.username).delete()
        Users.log(request, "user.password_reset", u)
        return Response({"temporary_password": password})


class UserOptions(View):
    """الأدوار والجهات التي يحق للمستخدم الحالي إنشاء حسابات ضمنها."""

    def get(self, request):
        request.access.require("manage_users")
        units = Unit.objects.all()
        if request.user.role in (c.OFFICE_HEAD, c.DISTRICT_MANAGER):
            units = units.filter(pk=request.user.unit_id)
        elif request.user.role == c.SECTION_MANAGER:
            units = units.exclude(kind=c.DISTRICT)
        if settings.SITE_MODE == "DISTRICT":
            units = units.filter(Q(code=settings.SITE_UNIT_CODE) | Q(kind=c.SECTION))
        return Response({
            "roles": [{"key": r, "label": c.ROLE_LABELS[r], "unit_kind": c.ROLE_UNIT_KIND[r],
                       "perms": sorted(c.ROLE_PERMS[r]), "allowed": sorted(allowed_perms(r))}
                      for r in c.MANAGEABLE_ROLES[request.user.role]],
            "units": [unit_data(u) for u in units], "grantable": c.GRANTABLE,
            "can_grant": request.user.role == c.SECTION_MANAGER,
            "internal_units": [unit_data(u) for u in Unit.objects.exclude(kind=c.DISTRICT)]
            if request.user.role == c.SECTION_MANAGER else []})
