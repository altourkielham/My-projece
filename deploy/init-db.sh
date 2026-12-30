#!/bin/sh
# يُنفذ مرة واحدة عند إنشاء قاعدة البيانات: حساب مالك، وحساب محدود للتطبيق.
set -e
psql -v ON_ERROR_STOP=1 -U postgres \
  -v owner="$(cat /run/secrets/db_owner)" -v app="$(cat /run/secrets/db_app)" <<'SQL'
CREATE ROLE records_app LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD :'app';
CREATE ROLE records_owner LOGIN NOSUPERUSER PASSWORD :'owner';
CREATE DATABASE records OWNER records_owner;
REVOKE CONNECT ON DATABASE records FROM PUBLIC;
GRANT CONNECT ON DATABASE records TO records_app;
SQL
