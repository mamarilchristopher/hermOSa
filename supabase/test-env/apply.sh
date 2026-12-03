#!/usr/bin/env bash
# TEST APP ONLY (CHRIS Dec 3): brings the TEST database up to date with the repo.
# Runs from .github/workflows/test-db.yml on every push to the `staging` branch (or by hand with "Run workflow").
#   * first run on an empty test project: every migration, the branch list (seed.sql) and fake demo data
#   * later runs: only migrations added since, each recorded in private.test_env_migrations
# It refuses to touch the real Hermosa OS database, or any database it didn't set up itself.
set -euo pipefail
: "${DB_URL:?TESTAPP_DB_URL secret is missing (GitHub > Settings > Secrets and variables > Actions)}"
REAL_REF="bnopatuopnenbdhrecdt" # the real Hermosa OS Supabase project
case "$DB_URL" in *"$REAL_REF"*) echo "STOP: this is the REAL Hermosa OS database. The test workflow never touches it."; exit 1;; esac
PSQL=${PSQL:-psql}
q() { $PSQL "$DB_URL" -v ON_ERROR_STOP=1 -X -q "$@"; }

state=$(q -At -c "select case when to_regclass('private.test_env_migrations') is not null then 'managed'
  when to_regclass('public.service_logs') is not null then 'foreign' else 'empty' end")
if [ "$state" = "foreign" ]; then
  echo "STOP: this database already has Hermosa OS tables but was not set up by the test workflow. Nothing was changed."; exit 1
fi
if [ "$state" = "empty" ]; then
  echo "Empty test database: setting it up from scratch."
  q -c "create schema if not exists private; create table private.test_env_migrations (name text primary key, applied_at timestamptz not null default now())"
fi

applied=0
for f in $(ls supabase/migrations/*.sql | sort); do
  name=$(basename "$f")
  done_already=$(q -At -c "select count(*) from private.test_env_migrations where name = '$name'")
  [ "$done_already" = "1" ] && continue
  echo "Applying $name"
  q -f "$f"
  q -c "insert into private.test_env_migrations (name) values ('$name')"
  applied=$((applied + 1))
done

if [ "$state" = "empty" ]; then
  q -f supabase/seed.sql
  q -f supabase/test-env/demo-data.sql
fi
echo "Done: $applied new migration(s) applied to the TEST database."
