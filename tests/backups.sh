#!/bin/sh
# Run in a disposable postgres:17-alpine container as postgres. See reliability.md.
set -eu
export PGHOST PGUSER=postgres PGDATABASE=suite BACKUP_DIR PGDATA
PGHOST=$(mktemp -d /tmp/mjx-db.XXXXXX)
PGDATA="$PGHOST/data"
BACKUP_DIR="$PGHOST/backups"
initdb --locale=C --encoding=UTF8 -A trust -N >/dev/null
pg_ctl -l "$PGHOST/log" -o "-h '' -k $PGHOST" -w start
trap 'pg_ctl -m fast -w stop' EXIT
createdb -w suite
sql() { psql -XAtq -v ON_ERROR_STOP=1 "$@"; }
run() { sh /ops/postgres.sh "$@"; }
reject() { if run "$@" >/dev/null 2>&1; then echo "Unexpected success: $*" >&2; exit 1; fi; }
for file in /migrations/000[0-8]_*.sql; do sql -f "$file"; done
sql <<'SQL'
INSERT INTO site_settings(key,value) VALUES
 ('pluginPackages','{"ext.test":{"enabled":true,"epoch":7,"grants":["admin.page","events.posts"]},"ext.old":{"enabled":true,"epoch":6,"grants":["events.links"]}}'),
 ('pluginEvents.ext.test','{"entries":[],"epoch":7}'),
 ('pluginEvents.ext.old','{"entries":[],"epoch":5}');
INSERT INTO posts(title,slug,content) VALUES ('original','slug','content');
SQL
sql -f /migrations/0009_plugin_event_outbox.sql
[ "$(sql -c "SELECT plugin_id||grants::text FROM plugin_event_subscriptions")" = 'ext.test{events.posts}' ]
sql -c "INSERT INTO plugin_event_outbox(plugin_id,epoch,payload) VALUES ('ext.test','7','{\"topic\":\"posts.changed\",\"id\":1}')"
archive=$(run backup)
run verify "$archive"
sql -c "UPDATE posts SET title='changed'"
reject restore "$archive" suite
reject restore "../$archive" restore_other
run restore "$archive" restore_suite
reject restore "$archive" restore_suite
[ "$(sql -d restore_suite -c 'SELECT title FROM posts')" = original ]
[ "$(sql -d restore_suite -c 'SELECT count(*) FROM plugin_event_outbox')" = 1 ]
[ "$(sql -c 'SELECT title FROM posts')" = changed ]
echo corrupt >>"$BACKUP_DIR/$archive/data.dump"
reject verify "$archive"
reject restore "$archive" restore_corrupt
[ "$(sql -c "SELECT count(*) FROM pg_database WHERE datname='restore_corrupt'")" = 0 ]
touch -t 200001010000 "$BACKUP_DIR/$archive"
reject schedule bad
BACKUP_INTERVAL_SECONDS=60 sh /ops/postgres.sh schedule >"$PGHOST/scheduled" &
pid=$!
for n in $(seq 1 100); do
    if [ -s "$PGHOST/scheduled" ] && [ ! -d "$BACKUP_DIR/$archive" ]; then break; fi
    sleep 0.1
done
kill "$pid"
[ ! -d "$BACKUP_DIR/$archive" ]
run verify "$(cat "$PGHOST/scheduled")"
echo "Backup, fresh restore, verification, overwrite protection, schedule and rotation passed"
