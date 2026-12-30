import hashlib
import secrets
from datetime import timedelta

from django.db.models import Q
from django.utils import timezone
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import APIException, AuthenticationFailed
from rest_framework.permissions import BasePermission

from .access import Access, EMPTY_SCOPE, apply_db_scope
from .models import LoginAttempt, Session
from .settings_store import get_setting


class PasswordChangeRequired(APIException):
    status_code = 403
    default_code = "password_change_required"
    default_detail = "يجب تغيير كلمة المرور المؤقتة قبل المتابعة"


def hash_token(token):
    return hashlib.sha256(token.encode()).hexdigest()


def client_ip(request):
    # nginx هو المنفذ الوحيد إلى التطبيق ويضبط X-Real-IP بنفسه
    return request.META.get("HTTP_X_REAL_IP") or request.META.get("REMOTE_ADDR")


def open_session(user, request, device):
    token = secrets.token_urlsafe(40)
    Session.objects.create(user=user, token_hash=hash_token(token), device=device[:120], ip=client_ip(request),
                           expires_at=timezone.now() + timedelta(hours=get_setting("session_hours")))
    return token


def locked(username, ip):
    """قفل مؤقت بعد تكرار الفشل على الحساب نفسه أو من الجهاز نفسه."""
    since = timezone.now() - timedelta(minutes=get_setting("lockout_minutes"))
    limit = get_setting("max_login_attempts")
    recent = LoginAttempt.objects.filter(at__gte=since)
    return (recent.filter(username=username).count() >= limit
            or recent.filter(ip=ip).count() >= limit * 5)


class SessionTokenAuthentication(BaseAuthentication):
    def authenticate_header(self, request):
        return "Bearer"

    def authenticate(self, request):
        apply_db_scope(EMPTY_SCOPE)
        parts = get_authorization_header(request).decode("latin-1").split()
        if len(parts) != 2 or parts[0].lower() != "bearer":
            return None
        now = timezone.now()
        idle = timedelta(minutes=get_setting("idle_minutes"))
        session = (Session.objects.select_related("user__unit")
                   .filter(Q(token_hash=hash_token(parts[1])), expires_at__gt=now, last_used_at__gt=now - idle,
                           user__is_active=True).first())
        if not session:
            raise AuthenticationFailed("انتهت الجلسة، يرجى تسجيل الدخول من جديد")
        # فحص التنبيهات في الخلفية لا يُعد نشاطاً، كي لا يعطل إنهاء الجلسة بالخمول
        if now - session.last_used_at > timedelta(minutes=1) and not request.META.get("HTTP_X_BACKGROUND"):
            Session.objects.filter(pk=session.pk).update(last_used_at=now)
        request.access = Access(session.user)
        request._request.access = request.access
        apply_db_scope(request.access.db_scope())
        return session.user, session


class IsReady(BasePermission):
    """مستخدم مسجل الدخول وقد غيّر كلمة المرور المؤقتة."""

    def has_permission(self, request, view):
        if not request.user:
            return False
        if request.user.must_change_password and not getattr(view, "allow_password_change", False):
            raise PasswordChangeRequired()
        return True
