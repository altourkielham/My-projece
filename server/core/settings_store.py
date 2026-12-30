from .models import SystemSetting

# المفتاح: (القيمة الافتراضية، الاسم، الحد الأدنى، الحد الأعلى) — النصوص حدّها الأعلى هو الطول
DEFINITIONS = {
    "system_name": ("نظام إدارة السجلات والوثائق", "اسم النظام", 3, 80),
    "logo_text": ("سجلات", "الشعار النصي", 1, 20),
    "organization": ("القسم الداخلي", "اسم الجهة في التقارير", 2, 120),
    "session_hours": (72, "مدة الجلسة القصوى (ساعة)", 1, 720),
    "idle_minutes": (480, "إنهاء الجلسة بعد خمول (دقيقة)", 5, 10080),
    "max_login_attempts": (5, "محاولات الدخول الفاشلة قبل القفل", 3, 20),
    "lockout_minutes": (15, "مدة القفل (دقيقة)", 1, 1440),
    "retention_years": (10, "مدة الاحتفاظ بالوثائق المؤرشفة (سنة)", 1, 100),
    "backup_hour": (2, "ساعة النسخ الاحتياطي اليومي (0-23)", 0, 23),
    "backup_keep": (14, "عدد النسخ الاحتياطية المحتفظ بها", 2, 365),
}
PUBLIC = ("system_name", "logo_text")


def all_settings():
    stored = dict(SystemSetting.objects.filter(key__in=DEFINITIONS).values_list("key", "value"))
    return {k: stored.get(k, d[0]) for k, d in DEFINITIONS.items()}


def get_setting(key):
    row = SystemSetting.objects.filter(key=key).values_list("value", flat=True).first()
    return DEFINITIONS[key][0] if row is None else row


def validate(key, value):
    default, label, low, high = DEFINITIONS[key]
    if isinstance(default, int):
        try:
            value = int(value)
        except (TypeError, ValueError):
            raise ValueError(f"{label}: أدخل رقماً صحيحاً")
        if not low <= value <= high:
            raise ValueError(f"{label}: القيمة يجب أن تكون بين {low} و{high}")
        return value
    value = str(value).strip()
    if not low <= len(value) <= high:
        raise ValueError(f"{label}: الطول يجب أن يكون بين {low} و{high} حرفاً")
    return value
