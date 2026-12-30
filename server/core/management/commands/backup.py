from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from core import backup as b


class Command(BaseCommand):
    help = "إنشاء نسخة احتياطية أو التحقق منها أو استعادتها"

    def add_arguments(self, parser):
        parser.add_argument("action", choices=["create", "verify", "restore", "list"])
        parser.add_argument("file", nargs="?")
        parser.add_argument("--yes", action="store_true", help="تأكيد الاستعادة")

    def handle(self, action, file, yes, **kw):
        root = Path(settings.BACKUP_ROOT)
        try:
            if action == "create":
                self.stdout.write(str(b.create().name))
                return
            if action == "list":
                for p in sorted(root.glob("*.rmbak")):
                    self.stdout.write(f"{p.name}  {p.stat().st_size // 1024} KB")
                return
            if not file:
                raise CommandError("حدد اسم ملف النسخة")
            path = Path(file) if Path(file).is_absolute() else root / file
            if not path.exists():
                raise CommandError(f"الملف غير موجود: {path}")
            if action == "verify":
                self.stdout.write(f"النسخة سليمة، تاريخها {b.verify(path)['created']}")
                return
            if not yes:
                raise CommandError("الاستعادة تستبدل البيانات الحالية؛ أضف --yes للتأكيد")
            b.verify(path)
            safety = b.create("prerestore")
            self.stdout.write(f"حُفظت نسخة أمان من الوضع الحالي: {safety.name}")
            meta = b.restore(path)
            from core.services import audit
            audit(None, "backup.restore", f"استعادة النسخة {path.name}", created=meta["created"])
            self.stdout.write(f"تمت الاستعادة إلى وضع {meta['created']}")
        except b.BackupError as e:
            raise CommandError(str(e))
