import uuid

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.postgres.indexes import GinIndex, OpClass
from django.db import models
from django.utils import timezone

from . import constants as c


class UUIDModel(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    class Meta:
        abstract = True


class Unit(models.Model):
    """جهة إدارية: القسم نفسه، أو مكتب داخلي، أو مكتب ناحية. المعرف والرمز ثابتان والاسم قابل للتغيير."""
    KINDS = [(c.SECTION, "القسم"), (c.OFFICE, "مكتب داخلي"), (c.DISTRICT, "مكتب ناحية")]
    id = models.UUIDField(primary_key=True, editable=False)
    code = models.CharField(max_length=12, unique=True)
    kind = models.CharField(max_length=10, choices=KINDS)
    name = models.CharField(max_length=120)
    order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["order"]
        constraints = [models.UniqueConstraint(fields=["name"], name="unit_name_unique")]

    @property
    def internal(self):
        return self.kind != c.DISTRICT


class UserManager(BaseUserManager):
    def create_user(self, username, password=None, **extra):
        user = self.model(username=username.strip().lower(), **extra)
        user.set_password(password)
        user.save()
        return user


class User(AbstractBaseUser, UUIDModel):
    username = models.CharField(max_length=60, unique=True)
    full_name = models.CharField(max_length=120)
    role = models.CharField(max_length=20, choices=c.ROLES)
    unit = models.ForeignKey(Unit, on_delete=models.PROTECT, related_name="users")
    extra_perms = models.JSONField(default=list)
    denied_perms = models.JSONField(default=list)
    is_active = models.BooleanField(default=True)
    must_change_password = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    created_by = models.ForeignKey("self", null=True, on_delete=models.PROTECT, related_name="+")

    USERNAME_FIELD = "username"
    REQUIRED_FIELDS = ["full_name"]
    objects = UserManager()

    class Meta:
        ordering = ["full_name"]


class UnitGrant(UUIDModel):
    """منح مستخدم داخلي صلاحيات على مكتب آخر داخل القسم."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="grants")
    unit = models.ForeignKey(Unit, on_delete=models.PROTECT)
    perms = models.JSONField(default=list)
    granted_by = models.ForeignKey(User, null=True, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "unit"], name="grant_unique")]


class Session(UUIDModel):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="sessions")
    token_hash = models.CharField(max_length=64, unique=True)
    device = models.CharField(max_length=120, blank=True)
    ip = models.GenericIPAddressField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_used_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()

    class Meta:
        ordering = ["-last_used_at"]


class LoginAttempt(models.Model):
    username = models.CharField(max_length=60)
    ip = models.GenericIPAddressField(null=True)
    at = models.DateTimeField(default=timezone.now)

    class Meta:
        indexes = [models.Index(fields=["username", "at"]), models.Index(fields=["ip", "at"])]


class Counter(models.Model):
    key = models.CharField(primary_key=True, max_length=80)
    value = models.BigIntegerField(default=0)


class Document(UUIDModel):
    unit = models.ForeignKey(Unit, on_delete=models.PROTECT, related_name="documents")
    doc_type = models.CharField(max_length=16, choices=c.DOC_TYPES)
    year = models.PositiveSmallIntegerField()
    serial = models.PositiveIntegerField()
    ref_number = models.CharField(max_length=80)
    ref_norm = models.CharField(max_length=80)
    title = models.CharField(max_length=300)
    issuer = models.CharField(max_length=200)
    issuer_norm = models.CharField(max_length=250, blank=True)
    doc_date = models.DateField()
    received_date = models.DateField(null=True)
    summary = models.TextField(blank=True)
    notes = models.TextField(blank=True)
    status = models.CharField(max_length=14, choices=c.DOC_STATUSES, default=c.DRAFT)
    status_note = models.TextField(blank=True)
    version = models.PositiveIntegerField(default=1)
    # مصدر الوثيقة إن كانت نسخة معتمدة واردة من ناحية
    origin_unit = models.ForeignKey(Unit, null=True, on_delete=models.PROTECT, related_name="+")
    origin_document_id = models.UUIDField(null=True)
    is_archived = models.BooleanField(default=False)
    archived_at = models.DateTimeField(null=True)
    archived_by = models.ForeignKey(User, null=True, on_delete=models.PROTECT, related_name="+")
    created_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)
    approved_at = models.DateTimeField(null=True)
    approved_by = models.ForeignKey(User, null=True, on_delete=models.PROTECT, related_name="+")
    is_deleted = models.BooleanField(default=False)
    deleted_reason = models.TextField(blank=True)
    deleted_by = models.ForeignKey(User, null=True, on_delete=models.PROTECT, related_name="+")
    deleted_at = models.DateTimeField(null=True)
    search_text = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["unit", "doc_type", "year", "serial"], name="doc_serial_unique"),
            # رقم مرجعي واحد داخل سجلات الجهة. نسخ النواحي تُميَّز بجهة المصدر كي لا يتعارض
            # رقم ناحية مع رقم ناحية أخرى.
            models.UniqueConstraint(fields=["unit", "origin_unit", "ref_norm"], nulls_distinct=False,
                                    condition=models.Q(is_deleted=False), name="doc_ref_unique"),
            models.UniqueConstraint(fields=["origin_document_id"], condition=models.Q(is_deleted=False),
                                    name="doc_origin_unique"),
        ]
        indexes = [
            models.Index(fields=["unit", "doc_type", "status"]),
            models.Index(fields=["unit", "-created_at"]),
            models.Index(fields=["doc_date"]),
            GinIndex(OpClass(models.F("search_text"), name="gin_trgm_ops"), name="doc_search_trgm"),
        ]


class DocumentVersion(UUIDModel):
    document = models.ForeignKey(Document, on_delete=models.PROTECT, related_name="versions")
    number = models.PositiveIntegerField()
    data = models.JSONField()
    attachment_ids = models.JSONField(default=list)
    reason = models.CharField(max_length=300, blank=True)
    created_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-number"]
        constraints = [models.UniqueConstraint(fields=["document", "number"], name="version_unique")]


class FileBase(UUIDModel):
    name = models.CharField(max_length=255)
    ext = models.CharField(max_length=6)
    size = models.BigIntegerField()
    sha256 = models.CharField(max_length=64, db_index=True)
    path = models.CharField(max_length=300)

    class Meta:
        abstract = True


class Attachment(FileBase):
    """الملف الأصلي لا يُعدَّل بعد رفعه؛ الاستبدال يعني مرفقاً جديداً في إصدار جديد."""
    OCR = [("pending", "بانتظار الاستخراج"), ("done", "مستخرج آلياً – يحتاج مراجعة"), ("reviewed", "تمت مراجعته"),
           ("empty", "لا يوجد نص"), ("failed", "تعذر الاستخراج")]
    document = models.ForeignKey(Document, null=True, on_delete=models.PROTECT, related_name="attachments")
    current = models.BooleanField(default=True)
    ocr_status = models.CharField(max_length=10, choices=OCR, default="pending")
    text = models.TextField(blank=True)
    text_norm = models.TextField(blank=True)
    text_reviewed_by = models.ForeignKey(User, null=True, on_delete=models.PROTECT, related_name="+")
    uploaded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    uploaded_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["uploaded_at"]
        indexes = [GinIndex(OpClass(models.F("text_norm"), name="gin_trgm_ops"), name="att_text_trgm")]


class Submission(UUIDModel):
    """معاملة إرسال: لقطة مستقلة من وثيقة الناحية لا تتغير بتعديل الأصل."""
    number = models.CharField(max_length=40, unique=True)
    district = models.ForeignKey(Unit, on_delete=models.PROTECT, related_name="submissions")
    # معرف مجرد دون علاقة: القسم لا يملك حق قراءة وثيقة الناحية الأصلية
    source_document_id = models.UUIDField(db_index=True)
    source_version = models.PositiveIntegerField()
    revision = models.PositiveIntegerField(default=1)
    status = models.CharField(max_length=14, choices=c.SUB_STATUSES, default=c.DRAFT)
    data = models.JSONField()
    title = models.CharField(max_length=300)
    doc_type = models.CharField(max_length=16, choices=c.DOC_TYPES)
    ref_number = models.CharField(max_length=80)
    cover_note = models.TextField(blank=True)
    decision_note = models.TextField(blank=True)
    section_ref = models.CharField(max_length=120, blank=True)
    section_document_id = models.UUIDField(null=True)
    created_by_name = models.CharField(max_length=120)
    created_by_id_ref = models.UUIDField(null=True)
    reviewer_name = models.CharField(max_length=120, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    sent_at = models.DateTimeField(null=True)
    decided_at = models.DateTimeField(null=True)
    updated_at = models.DateTimeField(auto_now=True)
    # للتبادل دون اتصال
    exported_at = models.DateTimeField(null=True)
    via_package = models.BooleanField(default=False)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [models.UniqueConstraint(fields=["source_document_id", "revision"], name="sub_revision_unique")]
        indexes = [models.Index(fields=["district", "status"])]


class SubmissionFile(FileBase):
    submission = models.ForeignKey(Submission, on_delete=models.PROTECT, related_name="files")

    class Meta:
        ordering = ["name"]


class SubmissionEvent(UUIDModel):
    submission = models.ForeignKey(Submission, on_delete=models.PROTECT, related_name="events")
    action = models.CharField(max_length=20)
    status = models.CharField(max_length=14, blank=True)
    note = models.TextField(blank=True)
    user_name = models.CharField(max_length=120)
    side = models.CharField(max_length=10)  # section | district | system
    at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["at"]


class Notification(UUIDModel):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="notifications")
    title = models.CharField(max_length=200)
    body = models.CharField(max_length=400, blank=True)
    link_type = models.CharField(max_length=12, blank=True)  # document | submission
    link_id = models.UUIDField(null=True)
    created_at = models.DateTimeField(default=timezone.now)
    read_at = models.DateTimeField(null=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "read_at"])]


class AuditLog(UUIDModel):
    """سجل إلحاقي فقط: قاعدة البيانات نفسها ترفض تعديله أو حذفه."""
    at = models.DateTimeField(default=timezone.now, db_index=True)
    user_id_ref = models.UUIDField(null=True)
    username = models.CharField(max_length=60, blank=True)
    full_name = models.CharField(max_length=120, blank=True)
    # system: عمليات تقنية وحسابات — section: وثائق القسم — معرف الناحية: عمليات تلك الناحية
    scope = models.CharField(max_length=36, db_index=True)
    action = models.CharField(max_length=40)
    label = models.CharField(max_length=300, blank=True)
    object_type = models.CharField(max_length=20, blank=True)
    object_id = models.CharField(max_length=36, blank=True)
    details = models.JSONField(default=dict)
    ip = models.GenericIPAddressField(null=True)

    class Meta:
        ordering = ["-at"]


class SystemSetting(models.Model):
    key = models.CharField(primary_key=True, max_length=40)
    value = models.JSONField()


class BackupJob(UUIDModel):
    STATUSES = [("requested", "بانتظار التنفيذ"), ("running", "قيد التنفيذ"), ("done", "مكتملة"),
                ("failed", "فشلت"), ("expired", "حُذفت وفق سياسة الاحتفاظ")]
    kind = models.CharField(max_length=10, default="manual")
    status = models.CharField(max_length=10, choices=STATUSES, default="requested")
    filename = models.CharField(max_length=120, blank=True)
    size = models.BigIntegerField(default=0)
    verified = models.BooleanField(default=False)
    error = models.TextField(blank=True)
    requested_by = models.CharField(max_length=120, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    finished_at = models.DateTimeField(null=True)

    class Meta:
        ordering = ["-created_at"]


class PeerKey(models.Model):
    """المفتاح العام لخادم الطرف الآخر في تبادل الحزم."""
    unit = models.OneToOneField(Unit, primary_key=True, on_delete=models.PROTECT)
    public_key = models.TextField()
    added_by = models.CharField(max_length=120)
    added_at = models.DateTimeField(default=timezone.now)


class PackageLog(UUIDModel):
    direction = models.CharField(max_length=6)  # export | import
    peer = models.ForeignKey(Unit, on_delete=models.PROTECT)
    kind = models.CharField(max_length=12)  # submissions | responses
    items = models.PositiveIntegerField(default=0)
    user_name = models.CharField(max_length=120)
    at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-at"]
