"""الثوابت المشتركة: أنواع السجلات، الحالات، الأدوار، الصلاحيات."""
import uuid

NAMESPACE = uuid.UUID("6f1d3c1e-9a54-4f0b-8f43-2d6a0f6f7a10")


def unit_id(code):
    """معرف ثابت يُشتق من الرمز، فيتطابق بين الخادم المركزي وخوادم النواحي."""
    return uuid.uuid5(NAMESPACE, code)


SECTION, OFFICE, DISTRICT = "section", "office", "district"

DISTRICTS = [
    ("DST-1", "مكتب معلومات الميادين"),
    ("DST-2", "مكتب معلومات ذيبان"),
    ("DST-3", "مكتب معلومات القورية"),
    ("DST-4", "مكتب معلومات صبيخان"),
    ("DST-5", "مكتب معلومات العشارة"),
]
OFFICES = [(f"OFF-{i:02d}", f"مكتب {i:02d}") for i in range(1, 12)]
SECTION_CODE = "SEC"

DOC_TYPES = [
    ("report", "التقارير"),
    ("study", "الدراسات"),
    ("briefing", "الإحاطات والأحداث العامة الإدارية"),
    ("incoming", "الكتب الواردة"),
    ("outgoing", "الكتب الصادرة"),
    ("statistic", "الإحصائيات"),
    ("periodic", "التقارير الدورية"),
    ("correspondence", "المراسلات"),
]
DOC_TYPE_LABELS = dict(DOC_TYPES)
TYPE_CODES = {"report": "REP", "study": "STD", "briefing": "BRF", "incoming": "INC",
              "outgoing": "OUT", "statistic": "STA", "periodic": "PER", "correspondence": "COR"}

DRAFT, REVIEW, APPROVED, RETURNED, REJECTED = "draft", "under_review", "approved", "returned", "rejected"
DOC_STATUSES = [(DRAFT, "مسودة"), (REVIEW, "قيد المراجعة"), (APPROVED, "معتمدة"),
                (RETURNED, "معادة للاستكمال"), (REJECTED, "مرفوضة")]
DOC_STATUS_LABELS = dict(DOC_STATUSES)

SENT, ARRIVED = "sent", "arrived"
SUB_STATUSES = [(DRAFT, "مسودة"), (SENT, "مرسلة"), (ARRIVED, "وصلت إلى القسم"), (REVIEW, "قيد المراجعة"),
                (RETURNED, "معادة للاستكمال"), (APPROVED, "معتمدة"), (REJECTED, "مرفوضة")]
SUB_STATUS_LABELS = dict(SUB_STATUSES)

# ---- الصلاحيات ----
PERMS = [
    ("view", "الاطلاع"),
    ("add", "الإضافة"),
    ("edit", "التعديل"),
    ("approve", "الاعتماد"),
    ("print", "الطباعة"),
    ("download", "التنزيل"),
    ("export", "التصدير"),
    ("manage_users", "إدارة المستخدمين"),
    ("manage_archive", "إدارة الأرشيف"),
    ("send", "الإرسال إلى القسم"),
    ("review", "مراجعة معاملات النواحي"),
    ("manage_units", "تسمية المكاتب"),
    ("view_audit", "الاطلاع على سجل العمليات"),
    ("delete_approved", "حذف الوثائق المعتمدة بإجراء موثق"),
    ("manage_system", "إدارة النظام والنسخ الاحتياطية"),
    ("exchange", "تبادل الحزم المشفرة"),
]
PERM_LABELS = dict(PERMS)
# الصلاحيات التي يمكن منحها على مكتب آخر
GRANTABLE = ["view", "add", "edit", "approve", "print", "download", "export", "manage_archive"]
SECTION_ONLY = {"review", "manage_units"}
DISTRICT_ONLY = {"send"}
SYSTEM_ONLY = {"manage_system"}

SYSADMIN = "sysadmin"
SECTION_MANAGER, SECTION_RECORDS = "section_manager", "section_records"
OFFICE_HEAD, OFFICE_CLERK = "office_head", "office_clerk"
DISTRICT_MANAGER, DISTRICT_RECORDS = "district_manager", "district_records"
DISTRICT_ENTRY, DISTRICT_READER = "district_entry", "district_reader"

ROLES = [
    (SYSADMIN, "مدير النظام"),
    (SECTION_MANAGER, "مدير القسم"),
    (SECTION_RECORDS, "مسؤول السجلات والأرشيف"),
    (OFFICE_HEAD, "مسؤول المكتب"),
    (OFFICE_CLERK, "موظف المكتب"),
    (DISTRICT_MANAGER, "مدير الناحية"),
    (DISTRICT_RECORDS, "مسؤول سجلات الناحية"),
    (DISTRICT_ENTRY, "موظف إدخال"),
    (DISTRICT_READER, "مستخدم قارئ"),
]
ROLE_LABELS = dict(ROLES)
ROLE_UNIT_KIND = {
    SYSADMIN: SECTION, SECTION_MANAGER: SECTION, SECTION_RECORDS: SECTION,
    OFFICE_HEAD: OFFICE, OFFICE_CLERK: OFFICE,
    DISTRICT_MANAGER: DISTRICT, DISTRICT_RECORDS: DISTRICT,
    DISTRICT_ENTRY: DISTRICT, DISTRICT_READER: DISTRICT,
}
_DOCS = {"view", "add", "edit", "approve", "print", "download", "export"}
ROLE_PERMS = {
    # مدير النظام دور تقني بحت: لا يطلع على محتوى الوثائق إطلاقاً.
    SYSADMIN: {"manage_users", "manage_units", "manage_system", "view_audit"},
    SECTION_MANAGER: _DOCS | {"manage_users", "manage_archive", "review", "manage_units",
                              "view_audit", "delete_approved", "exchange"},
    SECTION_RECORDS: _DOCS | {"manage_archive", "review", "exchange"},
    OFFICE_HEAD: _DOCS | {"manage_users"},
    OFFICE_CLERK: {"view", "add", "edit"},
    DISTRICT_MANAGER: _DOCS | {"manage_users", "manage_archive", "send", "view_audit",
                               "delete_approved", "exchange"},
    DISTRICT_RECORDS: _DOCS | {"manage_archive", "send", "exchange"},
    DISTRICT_ENTRY: {"view", "add", "edit", "send"},
    DISTRICT_READER: {"view"},
}
# من يستطيع إدارة أي دور
MANAGEABLE_ROLES = {
    SYSADMIN: [r for r, _ in ROLES],
    SECTION_MANAGER: [SECTION_RECORDS, OFFICE_HEAD, OFFICE_CLERK],
    OFFICE_HEAD: [OFFICE_CLERK],
    DISTRICT_MANAGER: [DISTRICT_RECORDS, DISTRICT_ENTRY, DISTRICT_READER],
}
