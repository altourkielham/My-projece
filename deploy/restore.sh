#!/usr/bin/env bash
# استعادة نسخة احتياطية:  sudo ./restore.sh اسم-الملف.rmbak
set -euo pipefail
cd "$(dirname "$0")"
[ -n "${1:-}" ] || { echo "حدد اسم ملف النسخة. النسخ المتاحة:"; bash backup.sh list; exit 1; }
set -a; . ./.env; set +a
[ -f "$BACKUP_DIR/$1" ] || { echo "الملف غير موجود في مجلد النسخ: $BACKUP_DIR/$1"; exit 1; }
chown 10001 "$BACKUP_DIR/$1"   # ملف منسوخ من قرص خارجي يكون مملوكاً لمستخدم آخر
docker compose exec -T worker python manage.py backup verify "$1"
if [ "${2:-}" != "--yes" ]; then
  read -rp "ستُستبدل البيانات الحالية بمحتوى هذه النسخة. اكتب (نعم) للمتابعة: " answer
  [ "$answer" = "نعم" ] || { echo "أُلغيت العملية"; exit 1; }
fi
docker compose stop gateway web worker
trap 'docker compose up -d --wait' EXIT
docker compose run --rm -T worker python manage.py backup restore "$1" --yes
docker compose run --rm -T migrate
