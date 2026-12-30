import secrets

from django.core.management.base import BaseCommand, CommandError

from core import constants as c
from core.models import Unit, User
from core.services import audit


class Command(BaseCommand):
    help = "إنشاء حساب مدير النظام بكلمة مرور مؤقتة، أو إعادة تعيينها عند ضياعها (--reset)"

    def add_arguments(self, parser):
        parser.add_argument("username")
        parser.add_argument("--reset", action="store_true")

    def handle(self, username, reset, **kw):
        username, password = username.strip().lower(), secrets.token_urlsafe(9)
        user = User.objects.filter(username=username).first()
        if reset:
            if not user or user.role != c.SYSADMIN:
                raise CommandError("لا يوجد مدير نظام بهذا الاسم")
            user.set_password(password)
            user.must_change_password = user.is_active = True
            user.save()
            user.sessions.all().delete()
        elif user:
            raise CommandError("اسم المستخدم موجود مسبقاً")
        else:
            user = User.objects.create_user(username, password, full_name="مدير النظام", role=c.SYSADMIN,
                                            unit=Unit.objects.get(code=c.SECTION_CODE))
        audit(None, "user.admin_reset" if reset else "user.create", username, user, user=user, source="server console")
        self.stdout.write(f"اسم المستخدم: {username}\nكلمة المرور المؤقتة: {password}")
