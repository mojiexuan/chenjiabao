#!/bin/sh
# POSIX sh + PostgreSQL 17 client utilities, mktemp, sha256sum and find.
set -eu
umask 077
export LC_ALL=C
root=${BACKUP_DIR:-/db_back}
interval=${BACKUP_INTERVAL_SECONDS:-86400}
days=${BACKUP_RETENTION_DAYS:-14}

fail() { echo "$*" >&2; exit 1; }
valid_name() {
    case "$1" in ''|*[!a-zA-Z0-9_]*) return 1 ;; esac
    [ "${#1}" -le 63 ]
}
valid_count() {
    case "$1" in ''|0*|*[!0-9]*) return 1 ;; esac
    [ "${#1}" -le 8 ]
}
valid_name "${PGDATABASE:-}" || fail "Set PGDATABASE to a simple database name"
case "$root" in /*) ;; *) fail "BACKUP_DIR must be absolute" ;; esac

verify() (
    cd "$1"
    [ "$(sha256sum data.dump)" = "$(cat sha256.txt)" ] || fail "Archive checksum mismatch"
    pg_restore --list data.dump >/dev/null
    pg_restore --exit-on-error --file=/dev/null data.dump
)

backup() {
    valid_count "$days" || fail "Invalid BACKUP_RETENTION_DAYS"
    mkdir -p "$root"
    tmp=$(mktemp -d "$root/.pending.XXXXXX")
    trap 'rm -f "$tmp/data.dump" "$tmp/sha256.txt"; rmdir "$tmp"' EXIT
    pg_dump --no-password --format=custom --file="$tmp/data.dump" --dbname="$PGDATABASE"
    (cd "$tmp" && sha256sum data.dump >sha256.txt)
    verify "$tmp"
    name="mjx-$PGDATABASE-$(date -u +%Y%m%dT%H%M%SZ)-${tmp##*.}"
    [ ! -e "$root/$name" ] || fail "Archive already exists"
    mv "$tmp" "$root/$name"
    trap - EXIT
    echo "$name"
    # Rotate only completed sets for this database, after a verified backup.
    find "$root" -mindepth 1 -maxdepth 1 -type d \
        -name "mjx-$PGDATABASE-????????T??????Z-??????" -mtime "+$days" \
        -exec sh -c '
            for dir do
                if [ -f "$dir/sha256.txt" ] && [ -f "$dir/data.dump" ]; then
                    rm -f "$dir/sha256.txt" "$dir/data.dump" && rmdir "$dir" || exit 1
                fi
            done
        ' sh {} +
}

case "${1:-}" in
    backup)
        [ "$#" = 1 ] || fail "Usage: backup"
        backup
        ;;
    schedule)
        [ "$#" = 1 ] && valid_count "$interval" && [ "$interval" -ge 60 ] || fail "Interval must be at least 60 seconds"
        valid_count "$days" || fail "Invalid BACKUP_RETENTION_DAYS"
        while :; do
            if sh "$0" backup; then
                sleep "$interval"
            else
                echo "Backup failed, retrying in 300 seconds" >&2
                sleep 300
            fi
        done
        ;;
    verify|restore)
        name=${2:-}
        case "$name" in *[!A-Za-z0-9_-]*) fail "Invalid archive name" ;; esac
        case "$name" in mjx-"$PGDATABASE"-????????T??????Z-??????) ;; *) fail "Expected archive directory name" ;; esac
        [ ! -L "$root/$name" ] || fail "Refusing archive symlink"
        verify "$root/$name"
        if [ "$1" = restore ]; then
            [ "$#" = 3 ] && valid_name "$3" && [ "$3" != "$PGDATABASE" ] || fail "Specify a fresh restore_NAME database"
            case "$3" in restore_?*) ;; *) fail "Database must start with restore_" ;; esac
            # createdb fails if the target already exists. No --clean, DROP,
            # reconnect to the source or registry switch, even on failure.
            createdb --no-password --maintenance-db=postgres --template=template0 \
                --encoding=UTF8 --lc-collate=C --lc-ctype=C "$3"
            pg_restore --no-password --exit-on-error --single-transaction --no-owner --no-acl \
                --dbname="$3" "$root/$name/data.dump"
        fi
        ;;
    *) fail "Use backup, schedule, verify ARCHIVE or restore ARCHIVE restore_NAME" ;;
esac
