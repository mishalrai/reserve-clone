#!/usr/bin/env bash
# Dump one PostgreSQL database to a timestamped custom-format file with a checksum,
# then prune old dumps. Any failure exits non-zero with "BACKUP FAILED" on stderr.
#
#   backup.sh [database]
#
# Connection: the standard libpq variables (PGHOST, PGPORT, PGUSER, PGPASSWORD or ~/.pgpass).
# The database is the first argument, or PGDATABASE.
#
#   BACKUP_DIR              where dumps are written             (default ./backups)
#   BACKUP_RETENTION_DAYS   delete dumps older than this        (default 14)
#   BACKUP_MIN_KEEP         newest dumps never deleted          (default 3)
#
# The path of the new dump is the only thing printed on stdout.
set -Eeuo pipefail
umask 077

log() { printf '%s backup: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }

DB="${1:-${PGDATABASE:-}}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
MIN_KEEP="${BACKUP_MIN_KEEP:-3}"
TMP=""

fail() {
  [ -n "$TMP" ] && rm -f "$TMP"
  log "BACKUP FAILED: $*"
  exit 1
}
trap 'fail "command failed at line $LINENO"' ERR

[ -n "$DB" ] || fail "no database given (argument or PGDATABASE)"
[[ "$DB" =~ ^[A-Za-z0-9_]+$ ]] || fail "database name may only contain letters, digits and underscores"
[[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]] || fail "BACKUP_RETENTION_DAYS must be a whole number"
[[ "$MIN_KEEP" =~ ^[0-9]+$ ]] || fail "BACKUP_MIN_KEEP must be a whole number"
for tool in pg_dump pg_restore; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool not found on PATH"
done

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'
  else return 1
  fi
}

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FINAL="$BACKUP_DIR/${DB}_${STAMP}.dump"
TMP="$FINAL.partial"
[ ! -e "$FINAL" ] || fail "$FINAL already exists"

log "dumping database '$DB' to $FINAL"
pg_dump --format=custom --compress=6 --dbname="$DB" --file="$TMP"

# A dump that cannot be listed is not a backup.
[ -s "$TMP" ] || fail "dump is empty"
ENTRIES="$(pg_restore --list "$TMP" | grep -c -v '^;' || true)"
[ "$ENTRIES" -gt 0 ] || fail "dump has no restorable entries"

SUM="$(sha256 "$TMP")" || fail "no sha256 tool (sha256sum or shasum) found"
mv "$TMP" "$FINAL"
TMP=""
printf '%s  %s\n' "$SUM" "$(basename "$FINAL")" > "$FINAL.sha256"
log "wrote $(wc -c < "$FINAL" | tr -d ' ') bytes, $ENTRIES entries, sha256 $SUM"

# Retention: never touch the newest MIN_KEEP dumps; of the rest, delete those past the age limit.
PRUNED=0
INDEX=0
while IFS= read -r old; do
  [ -n "$old" ] || continue
  INDEX=$((INDEX + 1))
  [ "$INDEX" -gt "$MIN_KEEP" ] || continue
  if [ -n "$(find "$old" -mtime +"$RETENTION_DAYS" -print 2>/dev/null)" ]; then
    rm -f "$old" "$old.sha256"
    PRUNED=$((PRUNED + 1))
    log "pruned $old"
  fi
done <<EOF
$(ls -1t "$BACKUP_DIR"/"${DB}"_*.dump 2>/dev/null || true)
EOF
log "retention: ${RETENTION_DAYS} days, keeping at least ${MIN_KEEP}; pruned ${PRUNED}"

printf '%s\n' "$FINAL"
