#!/usr/bin/env bash
# نسخة احتياطية فورية:  sudo ./backup.sh        وعرض النسخ:  sudo ./backup.sh list
set -euo pipefail
cd "$(dirname "$0")"
docker compose exec -T worker python manage.py backup "${1:-create}" ${2:+"$2"}
