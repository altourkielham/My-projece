#!/usr/bin/env bash
# تثبيت الخادم بخطوة واحدة على Ubuntu. يمكن إعادة تشغيله بأمان: لا يمس البيانات أو كلمات المرور الموجودة.
set -euo pipefail
cd "$(dirname "$0")"
umask 077

say() { printf '\n\033[1;36m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31mخطأ: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || fail "شغّل الأمر بصلاحية المدير:  sudo ./install.sh"

if ! docker compose version >/dev/null 2>&1; then
  say "تثبيت Docker (يحتاج إلى الإنترنت لمرة واحدة)..."
  apt-get update -q
  apt-get install -y docker.io docker-compose-v2 openssl
fi
systemctl enable --now docker >/dev/null 2>&1 || true

if [ ! -f .env ]; then
  ip_guess=$(hostname -I 2>/dev/null | awk '{print $1}')
  address=${SERVER_ADDRESS:-}
  mode=${SITE_MODE:-}
  code=${SITE_UNIT_CODE:-}
  if [ -z "$address" ]; then
    read -rp "عنوان الخادم على الشبكة [${ip_guess}]: " address
    address=${address:-$ip_guess}
  fi
  if [ -z "$mode" ]; then
    echo "نوع الخادم:  1) مقر القسم (المركزي)   2) خادم مستقل داخل ناحية بلا اتصال"
    read -rp "اختر [1]: " choice
    if [ "${choice:-1}" = 2 ]; then
      mode=DISTRICT
      echo "1) الميادين  2) ذيبان  3) القورية  4) صبيخان  5) العشارة"
      read -rp "رقم الناحية: " n
      case "$n" in [1-5]) code="DST-$n" ;; *) fail "رقم غير صحيح" ;; esac
    else
      mode=CENTRAL
    fi
  fi
  [[ "$address" =~ ^[A-Za-z0-9.-]+$ ]] || fail "العنوان غير صالح"
  cat > .env <<EOF
SERVER_ADDRESS=$address
SITE_MODE=$mode
SITE_UNIT_CODE=$code
HTTPS_PORT=${HTTPS_PORT:-8443}
TIME_ZONE=Asia/Damascus
MAX_UPLOAD_MB=50
BACKUP_DIR=./backups
EOF
fi
set -a; . ./.env; set +a

say "تجهيز كلمات المرور والمفاتيح..."
mkdir -p secrets certs "$BACKUP_DIR"
for name in secret_key db_super db_owner db_app; do
  [ -s "secrets/$name" ] || openssl rand -hex 32 > "secrets/$name"
done
[ -s secrets/backup_key ] || openssl rand -base64 32 > secrets/backup_key
# الحاوية تعمل بالمستخدم 10001؛ المجلد نفسه يبقى مغلقاً على المدير
chmod 700 secrets; chmod 444 secrets/*
chown 10001 "$BACKUP_DIR"; chmod 700 "$BACKUP_DIR"

if [ ! -s certs/server.crt ]; then
  if [[ "$SERVER_ADDRESS" =~ ^[0-9.]+$ ]]; then san="IP:$SERVER_ADDRESS"; else san="DNS:$SERVER_ADDRESS"; fi
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 -sha256 \
    -keyout certs/server.key -out certs/server.crt -subj "/CN=$SERVER_ADDRESS" -addext "subjectAltName=$san" 2>/dev/null
fi
chmod 644 nginx.conf proxy_params certs/server.crt; chmod 755 init-db.sh certs; chmod 600 certs/server.key

say "بناء النظام وتشغيله (قد تستغرق المرة الأولى عدة دقائق)..."
if [ -f records-images.tar ]; then docker load -i records-images.tar; else docker compose build; fi
docker compose up -d --wait --remove-orphans || { docker compose logs --tail 40; fail "تعذر تشغيل النظام"; }

if [ ! -f .admin-created ]; then
  say "حساب مدير النظام (احفظه الآن، لن يظهر مرة أخرى):"
  docker compose exec -T worker python manage.py create_admin admin
  touch .admin-created
fi

say "النظام يعمل"
echo "عنوان الخادم الذي يُدخل في التطبيق:   $SERVER_ADDRESS:$HTTPS_PORT"
echo "بصمة شهادة الخادم (قارنها بما يظهر في التطبيق عند أول اتصال):"
openssl x509 -in certs/server.crt -noout -fingerprint -sha256 | cut -d= -f2
echo
echo "مهم جداً: انسخ الملف التالي إلى قرص خارجي في مكان آمن. من دونه لا يمكن فتح النسخ الاحتياطية:"
echo "$(pwd)/secrets/backup_key"
