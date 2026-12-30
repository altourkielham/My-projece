"""العامل الخلفي: النسخ الاحتياطي، واستخراج النصوص، والتنظيف الدوري."""
import logging
import shutil
import time
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import close_old_connections
from django.utils import timezone

from core import backup, files
from core.models import Attachment, BackupJob, LoginAttempt, Session
from core.services import audit
from core.settings_store import get_setting
from core.textutil import normalize

log = logging.getLogger("core.worker")


def run_backups():
    now = timezone.localtime()
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    if now.hour >= get_setting("backup_hour") and not BackupJob.objects.filter(
            kind="scheduled", created_at__gte=today).exists():
        BackupJob.objects.create(kind="scheduled", requested_by="الجدولة اليومية")
    BackupJob.objects.filter(status="running").update(status="failed", error="توقف العامل أثناء التنفيذ")
    for job in BackupJob.objects.filter(status="requested").order_by("created_at"):
        job.status = "running"
        job.save()
        try:
            path = backup.create(job.kind)
            job.status, job.filename, job.size, job.verified = "done", path.name, path.stat().st_size, True
            removed = backup.prune(get_setting("backup_keep"))
            BackupJob.objects.filter(filename__in=removed).update(status="expired")
        except Exception as e:
            log.exception("backup failed")
            job.status, job.error = "failed", str(e)[:500]
        job.finished_at = timezone.now()
        job.save()
        audit(None, "backup.create", f"نسخة احتياطية: {job.get_status_display()} {job.filename}", job)


def run_ocr(limit=5):
    for a in Attachment.objects.filter(ocr_status="pending", document__isnull=False)[:limit]:
        try:
            text = files.extract_text(a).replace("\x00", "")
            values = {"text": text, "text_norm": normalize(text), "ocr_status": "done" if text else "empty"}
        except Exception as e:
            log.warning("ocr failed for %s: %s", a.id, e)
            values = {"ocr_status": "failed"}
        # لا يُكتب فوق نص راجعه المستخدم في هذه الأثناء
        Attachment.objects.filter(pk=a.pk, ocr_status="pending").update(**values)


def cleanup():
    now = timezone.now()
    for a in Attachment.objects.filter(document__isnull=True, uploaded_at__lt=now - timedelta(hours=24)):
        files.discard(a)
        a.delete()
    Session.objects.filter(expires_at__lt=now).delete()
    LoginAttempt.objects.filter(at__lt=now - timedelta(days=2)).delete()
    cache = settings.MEDIA_ROOT / ".preview"
    if cache.exists():
        for d in cache.iterdir():
            if time.time() - d.stat().st_mtime > 7 * 86400:
                shutil.rmtree(d, ignore_errors=True)


class Command(BaseCommand):
    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true")

    def handle(self, once, **kw):
        last_cleanup = 0
        while True:
            close_old_connections()
            try:
                run_backups()
                run_ocr()
                if time.time() - last_cleanup > 3600:
                    cleanup()
                    last_cleanup = time.time()
            except Exception:
                log.exception("worker cycle failed")
                if once:
                    raise
            if once:
                return
            time.sleep(5)
