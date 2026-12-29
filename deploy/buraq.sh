#!/usr/bin/env bash
# براق على خادم Ubuntu. الاستعمال: bash deploy/buraq.sh install|keys|sms-test|update|backup|restore|status|logs|admin
set -euo pipefail
cd "$(dirname "$0")/.."
say() { printf '\n\033[1;33m%s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m%s\033[0m\n' "$*" >&2; exit 1; }
set_env() { case "$2" in *"'"*) die "القيمة لا يجوز أن تحتوي على علامة '" ;; esac; touch .env; chmod 600 .env; { grep -v "^$1=" .env || true; printf "%s='%s'\n" "$1" "$2"; } > .env.new; chmod 600 .env.new; mv .env.new .env; }
get_env() { [ -f .env ] && sed -n "s/^$1=//p" .env | tail -n 1 | sed "s/^'\(.*\)'\$/\1/" || true; }
need_docker() { docker compose version >/dev/null 2>&1 || die "Docker غير موجود. شغّل أولاً: bash deploy/buraq.sh install"; docker info >/dev/null 2>&1 || die "لا أستطيع استعمال Docker. أعد الأمر مع sudo في أوله."; }
wait_up() { for _ in $(seq 1 60); do [ "$(docker compose ps app --format '{{.Health}}' 2>/dev/null)" = healthy ] && return; sleep 2; done; docker compose logs --tail 30 app; die "لم يعمل الخادم. الأسطر أعلاه تشرح السبب."; }

create_admin() { # create_admin [--reset]
  local email name pass again
  read -rp "بريد المالك (للدخول إلى لوحة المدير): " email
  read -rp "اسمك: " name
  read -rsp "كلمة المرور (8 أحرف على الأقل، فيها أرقام وحروف): " pass; echo
  read -rsp "أعد كلمة المرور: " again; echo
  [ "$pass" = "$again" ] || die "كلمتا المرور مختلفتان. أعد المحاولة: bash deploy/buraq.sh admin"
  ADMIN_PASSWORD="$pass" docker compose exec -T -e ADMIN_PASSWORD app node --import tsx scripts/create-admin.ts --email "$email" --name "$name" "$@"
  [ -n "$(get_env PUSH_CONTACT)" ] || set_env PUSH_CONTACT "mailto:$email"
}

install() {
  if ! docker compose version >/dev/null 2>&1; then
    . /etc/os-release; [ "${ID:-}" = ubuntu ] || die "هذا الأمر يثبّت Docker على Ubuntu فقط. على نظام آخر ثبّته بنفسك ثم أعد الأمر."
    [ "$(id -u)" = 0 ] || die "أعد الأمر مع sudo في أوله."
    say "تثبيت Docker…"; apt-get update -q; DEBIAN_FRONTEND=noninteractive apt-get install -yq docker.io docker-compose-v2 docker-buildx; systemctl enable --now docker 2>/dev/null || true
  fi
  need_docker
  local domain; domain="$(get_env DOMAIN)"
  if [ -z "$domain" ]; then
    read -rp "اسم النطاق (مثال: buraq.example.com): " domain
    domain="$(printf '%s' "$domain" | sed -E 's#^https?://##; s#/.*$##' | tr 'A-Z' 'a-z' | tr -d ' ')"
    printf '%s' "$domain" | grep -Eq '^([a-z0-9-]+\.)+[a-z0-9-]+$|^localhost$' || die "اسم النطاق غير صحيح: $domain"
    set_env DOMAIN "$domain"
  fi
  if [ "$domain" != localhost ] && ! getent hosts "$domain" >/dev/null; then say "تنبيه: النطاق $domain لا يشير إلى أي خادم بعد. أضف سجل A بعنوان هذا الخادم عند مزود النطاق، وإلا فلن تصدر شهادة HTTPS."; fi
  if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q 'Status: active'; then ufw allow 80,443/tcp >/dev/null; ufw allow 443/udp >/dev/null; fi
  say "بناء التطبيقات وتشغيلها… (أول مرة تأخذ عدة دقائق)"; docker compose up -d --build; wait_up
  say "حساب المالك"; create_admin || say "لم يُنشأ حساب جديد (قد يكون موجوداً). لتغييره: bash deploy/buraq.sh admin --reset"
  docker compose up -d >/dev/null; wait_up
  say "جاهز:"; printf '  الزبون   https://%s/\n  المتجر   https://%s/partner/\n  السائق   https://%s/driver/\n  المدير   https://%s/admin/\n' "$domain" "$domain" "$domain" "$domain"
  echo; echo "لإضافة مفتاح Google أو الرسائل: bash deploy/buraq.sh keys"
}

keys() {
  need_docker; local k v label
  echo "اكتب القيمة ثم Enter. اتركها فارغة لتبقى كما هي، واكتب - لحذفها."
  while IFS='|' read -r k label <&3; do
    [ -n "$(get_env "$k")" ] && label="$label [موجود]"
    read -rp "$label: " v
    case "$v" in '') ;; -) set_env "$k" '' ;; *) set_env "$k" "$v" ;; esac
  done 3<<< $'GOOGLE_CLIENT_ID|معرّف Google (Client ID)\nSMSGATE_USERNAME|اسم المستخدم في SMSGate\nSMSGATE_PASSWORD|كلمة المرور في SMSGate\nTELEGRAM_GATEWAY_TOKEN|رمز Telegram Gateway\nSMS_WEBHOOK_URL|عنوان بوابة الرسائل القصيرة\nMESSAGE_WEBHOOK_TOKEN|كلمة سر البوابة (إن وُجدت)'
  docker compose up -d; wait_up; say "حُفظت، والخادم يعمل بها."
}

backup() {
  need_docker; mkdir -p backups; chmod 700 backups; local f="backups/buraq-$(date +%Y%m%d-%H%M%S).tar.gz"
  docker compose exec -T app sh -c 'set -e; d=$(mktemp -d); trap "rm -rf $d" EXIT; node -e "new (require(\"node:sqlite\").DatabaseSync)(process.env.BURAQ_DB).exec(\"VACUUM INTO \x27\" + process.argv[1] + \"\x27\")" "$d/buraq.db"; ln -s /data/uploads "$d/uploads"; mkdir -p /data/receipts; ln -s /data/receipts "$d/receipts"; tar -C "$d" -czhf - .' > "$f.part" || { rm -f "$f.part"; die "فشل النسخ. الأسطر أعلاه تشرح السبب."; }
  gzip -t "$f.part"; mv "$f.part" "$f"; chmod 600 "$f"; say "نسخة كاملة مع الصور: $f ($(du -h "$f" | cut -f1)). انقلها إلى جهاز آخر."
}

restore() {
  need_docker; local f="${1:-}"; [ -f "$f" ] || die "اكتب مسار النسخة. مثال: bash deploy/buraq.sh restore backups/buraq-….tar.gz"
  read -rp "ستعود كل البيانات إلى وقت هذه النسخة (البيانات الحالية تُحفظ جانباً). اكتب نعم للمتابعة: " ok; [ "$ok" = نعم ] || die "أُلغي."
  docker compose stop app
  docker compose run --rm -T --no-deps app sh -c 'set -e; n=/data/restore-new; rm -rf "$n"; mkdir "$n"; trap "rm -rf $n" EXIT; tar -C "$n" -xzf -; [ -d "$n/uploads" ]; node --import tsx scripts/restore-backup.ts "$n/buraq.db"; mv /data/uploads "/data/uploads.before-restore-$(date +%Y%m%d-%H%M%S)"; mv "$n/uploads" /data/uploads; if [ -d "$n/receipts" ]; then if [ -d /data/receipts ]; then mv /data/receipts "/data/receipts.before-restore-$(date +%Y%m%d-%H%M%S)"; fi; mv "$n/receipts" /data/receipts; fi' < "$f" || { docker compose start app; wait_up; die "النسخة تالفة. لم يتغير شيء."; }
  docker compose up -d; wait_up; say "تمت الاستعادة."
}

update() { need_docker; backup; if [ -d .git ]; then git pull --ff-only; fi; docker compose up -d --build; wait_up; docker image prune -f >/dev/null; say "يعمل الآن بآخر نسخة."; }

cmd="${1:-}"; shift || true
case "$cmd" in
  install|keys|backup|update) "$cmd" ;;
  restore) restore "$@" ;;
  admin) need_docker; create_admin "$@"; docker compose up -d >/dev/null ;;
  sms-test) need_docker; docker compose exec -T app node --import tsx scripts/sms-test.ts "$@" ;;
  status) need_docker; docker compose ps ;;
  logs) need_docker; docker compose logs --tail 100 -f ;;
  *) sed -n 2p "$0" ;;
esac
