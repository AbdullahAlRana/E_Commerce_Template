#!/bin/sh
# Puts a copy made by backup.sh back. Replaces everything in the database: see "Backups" in README.md.
set -eu
export PGOPTIONS="-c client_min_messages=warning"
trap "rm -f /tmp/restore.sql" EXIT
BACKUPS=${BACKUPS:-/backups}
PHOTOS=${PHOTOS:-/photos}
file="$BACKUPS/$(basename "${1:-}")"
if [ -z "${1:-}" ] || [ ! -f "$file" ]; then
  echo "Name the copy to put back. There are:"; ls -1 "$BACKUPS" | grep '^database-.*\.dump$' || echo "(none)"
  exit 1
fi
# Emptied first, so tables added by a later version don't stay behind. All or nothing: if anything fails, the database stays as it was.
{ echo 'DROP SCHEMA public CASCADE;'; pg_restore --no-owner --file=- "$file" && echo '-- complete'; } > /tmp/restore.sql
tail -n 1 /tmp/restore.sql | grep -q '^-- complete$' || { echo "$file can't be read." >&2; exit 1; }
# A copy brings its own schema line only when it isn't the standard one.
grep -q '^CREATE SCHEMA public;' /tmp/restore.sql || sed -i '1s/$/ CREATE SCHEMA public;/' /tmp/restore.sql
psql --quiet --no-psqlrc --set ON_ERROR_STOP=1 --single-transaction --dbname="$PGDATABASE" --file=/tmp/restore.sql >/dev/null
if [ -d "$BACKUPS/photos" ]; then
  cp -R "$BACKUPS/photos/." "$PHOTOS/"
  chown -R "$(stat -c %u:%g "$PHOTOS")" "$PHOTOS"
  chmod -R u+rwX "$PHOTOS"
fi
echo "Put back $file"
