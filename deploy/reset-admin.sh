#!/usr/bin/env bash
# كلمة مرور مؤقتة جديدة لمدير النظام عند نسيانها:  sudo ./reset-admin.sh admin
set -euo pipefail
cd "$(dirname "$0")"
docker compose exec -T worker python manage.py create_admin "${1:-admin}" --reset
