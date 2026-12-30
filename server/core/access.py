"""منطق الصلاحيات المركزي. كل واجهة برمجية تمر من هنا، ثم تعيد سياسات RLS التحقق داخل PostgreSQL."""
from django.db import connection
from rest_framework.exceptions import PermissionDenied

from . import constants as c
from .models import Unit

WRITE_PERMS = {"add", "edit", "approve", "manage_archive", "delete_approved"}


def allowed_perms(role):
    """الصلاحيات التي يجوز أصلاً منحها لهذا الدور."""
    kind = c.ROLE_UNIT_KIND[role]
    if role == c.SYSADMIN:
        return set(c.ROLE_PERMS[c.SYSADMIN])
    out = {p for p, _ in c.PERMS} - c.SYSTEM_ONLY
    return out - (c.SECTION_ONLY if kind == c.DISTRICT else c.DISTRICT_ONLY)


def role_perms(role, extra=(), denied=()):
    return ((set(c.ROLE_PERMS[role]) | set(extra)) - set(denied)) & allowed_perms(role)


class Access:
    """صلاحيات مستخدم واحد خلال طلب واحد."""

    def __init__(self, user):
        self.user = user
        self.perms = role_perms(user.role, user.extra_perms, user.denied_perms)
        self.units = {}
        if user.role != c.SYSADMIN:
            if user.role in (c.SECTION_MANAGER, c.SECTION_RECORDS):
                own = Unit.objects.exclude(kind=c.DISTRICT).values_list("id", flat=True)
            else:
                own = [user.unit_id]
            self.units = {u: set(self.perms) for u in own}
            if user.unit.internal:
                for g in user.grants.exclude(unit__kind=c.DISTRICT):
                    self.units[g.unit_id] = self.units.get(g.unit_id, set()) | (set(g.perms) & set(c.GRANTABLE))

    @property
    def is_district(self):
        return self.user.unit.kind == c.DISTRICT

    def has(self, perm):
        return perm in self.perms

    def can(self, perm, unit_id):
        perms = self.units.get(unit_id, ())
        return "view" in perms and perm in perms

    def units_with(self, perm):
        return [u for u, p in self.units.items() if perm in p and "view" in p]

    def require(self, perm, unit_id=None):
        ok = self.has(perm) if unit_id is None else self.can(perm, unit_id)
        if not ok:
            raise PermissionDenied(f"لا تملك صلاحية: {c.PERM_LABELS[perm]}")

    @property
    def submission_scope(self):
        if self.is_district:
            return str(self.user.unit_id) if self.has("view") else ""
        return "section" if self.has("review") else ""

    @property
    def audit_scopes(self):
        if not self.has("view_audit"):
            return []
        if self.user.role == c.SYSADMIN:
            return ["system"]
        return [str(self.user.unit_id)] if self.is_district else ["section"]

    def db_scope(self):
        writable = {u for u in self.units_with("view") if self.units[u] & WRITE_PERMS}
        return {
            "app.user_id": str(self.user.id),
            "app.view_units": ",".join(map(str, self.units_with("view"))),
            "app.write_units": ",".join(map(str, writable)),
            "app.sub_scope": self.submission_scope,
            "app.sub_write": "on" if self.perms & {"send", "review", "exchange"} else "off",
            "app.audit_scopes": ",".join(self.audit_scopes),
        }


EMPTY_SCOPE = {"app.user_id": "", "app.view_units": "", "app.write_units": "",
               "app.sub_scope": "", "app.sub_write": "off", "app.audit_scopes": ""}


def apply_db_scope(scope):
    """تثبيت نطاق المستخدم داخل المعاملة الحالية فقط (يزول بانتهائها)."""
    with connection.cursor() as cur:
        cur.execute("SELECT " + ", ".join(["set_config(%s, %s, true)"] * len(scope)),
                    [x for kv in scope.items() for x in kv])
