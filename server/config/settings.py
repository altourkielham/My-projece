"""إعدادات الخادم. كل القيم الحساسة تأتي من متغيرات البيئة أو ملفات الأسرار."""
import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent


def env(name, default=None, required=False):
    path = os.environ.get(name + "_FILE")
    value = Path(path).read_text().strip() if path else os.environ.get(name, default)
    if required and not value:
        raise ImproperlyConfigured(f"المتغير {name} مطلوب")
    return value


SECRET_KEY = env("SECRET_KEY", required=True)
DEBUG = env("DEBUG", "0") == "1"
ALLOWED_HOSTS = env("ALLOWED_HOSTS", "*").split(",")

# CENTRAL: خادم مقر القسم — DISTRICT: خادم مستقل داخل ناحية غير متصلة
SITE_MODE = env("SITE_MODE", "CENTRAL")
SITE_UNIT_CODE = env("SITE_UNIT_CODE", "")
if SITE_MODE not in ("CENTRAL", "DISTRICT"):
    raise ImproperlyConfigured("SITE_MODE يجب أن يكون CENTRAL أو DISTRICT")
if SITE_MODE == "DISTRICT" and not SITE_UNIT_CODE:
    raise ImproperlyConfigured("SITE_UNIT_CODE مطلوب في وضع الناحية")

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "django.contrib.postgres",
    "rest_framework",
    "core",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.common.CommonMiddleware",
]
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
APPEND_SLASH = False
TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "DIRS": [BASE_DIR / "core" / "templates"],
}]

# الخادم يعمل بحساب محدود الصلاحيات (تسري عليه سياسات RLS)،
# بينما الترحيلات والعامل الخلفي والنسخ الاحتياطي تعمل بحساب المالك.
DB_APP_ROLE = env("DB_APP_USER", "records_app")
_owner = env("DB_ROLE", "app") == "owner"
DATABASES = {"default": {
    "ENGINE": "django.db.backends.postgresql",
    "NAME": env("DB_NAME", "records"),
    "HOST": env("DB_HOST", "127.0.0.1"),
    "PORT": env("DB_PORT", "5432"),
    "USER": env("DB_OWNER_USER", "records_owner") if _owner else DB_APP_ROLE,
    "PASSWORD": env("DB_OWNER_PASSWORD") if _owner else env("DB_APP_PASSWORD"),
    "ATOMIC_REQUESTS": True,
    "CONN_MAX_AGE": 60,
    "CONN_HEALTH_CHECKS": True,
}}

AUTH_USER_MODEL = "core.User"
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 10}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
     "OPTIONS": {"user_attributes": ("username", "full_name")}},
]

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["core.auth.SessionTokenAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["core.auth.IsReady"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "EXCEPTION_HANDLER": "core.api.base.exception_handler",
    "UNAUTHENTICATED_USER": None,
}

LANGUAGE_CODE = "ar"
TIME_ZONE = env("TIME_ZONE", "Asia/Damascus")
USE_TZ = True
USE_I18N = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

MEDIA_ROOT = Path(env("MEDIA_ROOT", str(BASE_DIR / "var" / "media")))
BACKUP_ROOT = Path(env("BACKUP_ROOT", str(BASE_DIR / "var" / "backups")))
KEYS_ROOT = Path(env("KEYS_ROOT", str(BASE_DIR / "var" / "keys")))
BACKUP_KEY = env("BACKUP_KEY", "")
FONT_FILE = BASE_DIR / "assets" / "fonts" / "Cairo.ttf"

MAX_UPLOAD_MB = int(env("MAX_UPLOAD_MB", "50"))
DATA_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024
FILE_UPLOAD_PERMISSIONS = 0o600
FILE_UPLOAD_DIRECTORY_PERMISSIONS = 0o700
# مسؤولية المرور عبر HTTPS تقع على nginx؛ لا يُنشر منفذ التطبيق مباشرة.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_CONTENT_TYPE_NOSNIFF = True

LOGGING = {
    "version": 1, "disable_existing_loggers": False,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "WARNING"},
    "loggers": {"core": {"level": "INFO"}},
}
