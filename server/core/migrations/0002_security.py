from pathlib import Path

from django.conf import settings
from django.db import migrations

from core import constants as c

# حقوق الحساب المحدود: أقل ما يلزم لكل جدول
GRANTS = {
    "core_unit": "SELECT, UPDATE (name)",
    "core_user": "SELECT, INSERT, UPDATE",
    "core_unitgrant": "SELECT, INSERT, UPDATE, DELETE",
    "core_session": "SELECT, INSERT, UPDATE, DELETE",
    "core_loginattempt": "SELECT, INSERT, DELETE",
    "core_counter": "SELECT, INSERT, UPDATE",
    "core_document": "SELECT, INSERT, UPDATE",
    "core_documentversion": "SELECT, INSERT",
    "core_attachment": "SELECT, INSERT, UPDATE, DELETE",
    "core_submission": "SELECT, INSERT, UPDATE",
    "core_submissionfile": "SELECT, INSERT",
    "core_submissionevent": "SELECT, INSERT",
    "core_notification": "SELECT, INSERT, UPDATE",
    "core_auditlog": "SELECT, INSERT",
    "core_systemsetting": "SELECT, INSERT, UPDATE",
    "core_backupjob": "SELECT, INSERT",
    "core_peerkey": "SELECT, INSERT, UPDATE",
    "core_packagelog": "SELECT, INSERT",
}


def seed_units(apps, schema_editor):
    Unit = apps.get_model("core", "Unit")
    rows = [(c.SECTION_CODE, c.SECTION, "السجلات العامة للقسم")]
    rows += [(code, c.OFFICE, name) for code, name in c.OFFICES]
    rows += [(code, c.DISTRICT, name) for code, name in c.DISTRICTS]
    for order, (code, kind, name) in enumerate(rows):
        Unit.objects.create(id=c.unit_id(code), code=code, kind=kind, name=name, order=order)


def security(apps, schema_editor):
    role = settings.DB_APP_ROLE
    with schema_editor.connection.cursor() as cur:
        cur.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", [role])
        if not cur.fetchone():
            raise RuntimeError(f"حساب قاعدة البيانات {role} غير موجود؛ أنشئه قبل تنفيذ الترحيلات")
        cur.execute((Path(__file__).parent.parent / "rls.sql").read_text())
        q = schema_editor.quote_name(role)
        cur.execute(f"GRANT USAGE ON SCHEMA public TO {q}")
        for table, rights in GRANTS.items():
            cur.execute(f"GRANT {rights} ON {table} TO {q}")
        cur.execute(f"GRANT USAGE ON SEQUENCE core_loginattempt_id_seq TO {q}")


class Migration(migrations.Migration):
    dependencies = [("core", "0001_initial")]
    operations = [
        migrations.RunPython(seed_units, migrations.RunPython.noop),
        migrations.RunPython(security),
    ]
