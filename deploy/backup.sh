#!/bin/sh
# Copies the database and the photos to /backups, now and then once a day. Started by compose.yaml.
# "backup.sh once" makes one copy and stops.
set -u
umask 077
BACKUPS=${BACKUPS:-/backups}
PHOTOS=${PHOTOS:-/photos}
KEEP=${BACKUP_KEEP_DAYS:-14}
case $KEEP in ''|*[!0-9]*) echo "BACKUP_KEEP_DAYS must be a whole number of days." >&2; exit 1;; esac

copy_database() {
  file="$BACKUPS/database-$(date -u +%Y%m%d-%H%M%S).dump"
  # A file gets its final name only when it is complete and can be read back.
  pg_dump --format=custom --file="$file.part" && pg_restore --list "$file.part" >/dev/null && mv "$file.part" "$file" && echo "Database saved to $file"
}

# Photos never change once uploaded, so only new ones are copied. Deleted ones are kept: older database copies may need them.
copy_photos() {
  [ -d "$PHOTOS" ] || return 0
  mkdir -p "$BACKUPS/photos" && cd "$PHOTOS" || return 1
  find . -type f | while IFS= read -r photo; do
    [ -e "$BACKUPS/photos/$photo" ] && continue
    mkdir -p "$BACKUPS/photos/$(dirname "$photo")" && cp "$photo" "$BACKUPS/photos/$photo.part" && mv "$BACKUPS/photos/$photo.part" "$BACKUPS/photos/$photo" || exit 1
  done
}

backup() {
  mkdir -p "$BACKUPS" || return 1
  rm -f "$BACKUPS"/database-*.part
  copy_database || return 1
  copy_photos || return 1
  # Old copies go only after a new one was made.
  find "$BACKUPS" -maxdepth 1 -name 'database-*.dump' -mtime "+$KEEP" -exec rm -f {} +
}

if [ "${1:-}" = once ]; then backup; exit; fi

trap 'exit 0' TERM INT
while :; do
  if backup; then wait_for=86400; else echo "The backup failed. Trying again in an hour." >&2; wait_for=3600; fi
  sleep "$wait_for" & wait $!
done
