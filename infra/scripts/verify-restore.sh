#!/usr/bin/env bash
# Restore drill: back up a source database, restore the dump into a fresh scratch database,
# and prove the copy is complete:
#   - every table has the same number of rows as the source;
#   - the migrations table came across, with every migration finished;
#   - the btree_gist extension and the "VehicleAllocation_no_overlap" exclusion constraint
#     exist with the same definition, and the constraint really rejects an overlap;
#   - the same number of constraints and indexes exist.
# The scratch database and the temporary dump are removed afterwards, pass or fail.
#
#   verify-restore.sh <source-database>
#
# Connection: the standard libpq variables. The connecting role must be able to create and
# drop a database. The source is only read.
#
#   KEEP_SCRATCH=true   leave the scratch database and dump in place for inspection
#
# Exit codes: 0 verified, 1 a check failed or an error occurred, 2 the source changed while
# it was being dumped (run again at a quieter moment).
set -Eeuo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
log() { printf '%s verify-restore: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }

SRC="${1:-}"
[ -n "$SRC" ] || { log "usage: verify-restore.sh <source-database>"; exit 1; }
[[ "$SRC" =~ ^[A-Za-z0-9_]+$ ]] || { log "database name may only contain letters, digits and underscores"; exit 1; }

SCRATCH="$(printf '%s' "$SRC" | cut -c1-30)_rv_$(date -u +%Y%m%d%H%M%S)_$$"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/sawari-verify-restore.XXXXXX")"
FAILURES=0

cleanup() {
  local code=$?
  trap - EXIT
  if [ "${KEEP_SCRATCH:-false}" = true ]; then
    log "KEEP_SCRATCH=true: leaving database '$SCRATCH' and $WORK"
  else
    dropdb --if-exists "$SCRATCH" >/dev/null 2>&1 || log "warning: could not drop scratch database '$SCRATCH'"
    rm -rf "$WORK"
    log "cleaned up scratch database '$SCRATCH' and temporary dump"
  fi
  exit "$code"
}
trap cleanup EXIT
trap 'log "VERIFY FAILED: command failed at line $LINENO"; exit 1' ERR

q() { psql -X -v ON_ERROR_STOP=1 -At -F ' ' -d "$1" -c "$2"; }

# Exact row counts for every table in one statement, so they come from a single snapshot.
COUNTS_SQL="
  SELECT table_name,
         (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text::bigint
  FROM information_schema.tables
  WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
  ORDER BY table_name"
MIGRATIONS_SQL="SELECT migration_name, checksum, finished_at IS NOT NULL AND rolled_back_at IS NULL FROM _prisma_migrations ORDER BY migration_name"
CONSTRAINT_SQL="SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid WHERE c.conname = 'VehicleAllocation_no_overlap' AND c.contype = 'x' AND t.relname = 'VehicleAllocation'"
STRUCTURE_SQL="
  SELECT 'constraints', count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public'
  UNION ALL SELECT 'indexes', count(*) FROM pg_indexes WHERE schemaname = 'public'
  UNION ALL SELECT 'enum types', count(*) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typtype = 'e'
  UNION ALL SELECT 'btree_gist extension', count(*) FROM pg_extension WHERE extname = 'btree_gist'"

check() { # check <description> <expected> <actual>
  if [ "$2" = "$3" ] && [ -n "$2" ]; then
    printf '  PASS  %s\n' "$1"
  else
    printf '  FAIL  %s\n' "$1"
    FAILURES=$((FAILURES + 1))
  fi
}

log "source '$SRC' -> scratch '$SCRATCH'"
BEFORE="$(q "$SRC" "$COUNTS_SQL")"
[ -n "$BEFORE" ] || { log "VERIFY FAILED: source '$SRC' has no tables"; exit 1; }

DUMP="$(BACKUP_DIR="$WORK" BACKUP_RETENTION_DAYS=36500 "$HERE/backup.sh" "$SRC")"

AFTER="$(q "$SRC" "$COUNTS_SQL")"
if [ "$BEFORE" != "$AFTER" ]; then
  log "the source changed while it was being dumped; counts cannot be compared. Run again."
  exit 2
fi

"$HERE/restore.sh" "$DUMP" "$SCRATCH" --create

RESTORED="$(q "$SCRATCH" "$COUNTS_SQL")"

printf '\nRow counts (source = restored)\n'
printf '  %-28s %10s %10s\n' 'table' "$SRC" 'restored'
MISMATCH=0
while read -r table src_count; do
  dst_count="$(printf '%s\n' "$RESTORED" | awk -v t="$table" '$1 == t {print $2}')"
  mark=''
  if [ "$src_count" != "$dst_count" ]; then mark='  <-- MISMATCH'; MISMATCH=$((MISMATCH + 1)); fi
  printf '  %-28s %10s %10s%s\n' "$table" "$src_count" "${dst_count:-missing}" "$mark"
done <<EOF
$AFTER
EOF
TOTAL_TABLES="$(printf '%s\n' "$AFTER" | wc -l | tr -d ' ')"
TOTAL_ROWS="$(printf '%s\n' "$AFTER" | awk '{s += $2} END {print s + 0}')"

printf '\nChecks\n'
check "row counts identical in all $TOTAL_TABLES tables ($TOTAL_ROWS rows)" "$AFTER" "$RESTORED"

SRC_MIG="$(q "$SRC" "$MIGRATIONS_SQL")"
DST_MIG="$(q "$SCRATCH" "$MIGRATIONS_SQL")"
check "_prisma_migrations identical ($(printf '%s\n' "$SRC_MIG" | grep -c . || true) migrations)" "$SRC_MIG" "$DST_MIG"
UNFINISHED="$(printf '%s\n' "$DST_MIG" | grep -c ' f$' || true)"
check "every migration finished and not rolled back" "0" "$UNFINISHED"

SRC_CON="$(q "$SRC" "$CONSTRAINT_SQL")"
DST_CON="$(q "$SCRATCH" "$CONSTRAINT_SQL")"
check "VehicleAllocation_no_overlap exclusion constraint present with the same definition" "$SRC_CON" "$DST_CON"
[ -z "$DST_CON" ] || printf '        %s\n' "$DST_CON"

check "constraint, index, enum and extension counts identical" "$(q "$SRC" "$STRUCTURE_SQL")" "$(q "$SCRATCH" "$STRUCTURE_SQL")"
q "$SCRATCH" "$STRUCTURE_SQL" | sed 's/^/        /'

# The constraint has to work, not just exist: two overlapping active allocations for one
# vehicle must be refused. Runs inside a block that leaves no rows behind.
cat > "$WORK/overlap.sql" <<'SQL'
DO $$
DECLARE v text;
BEGIN
  SELECT id INTO v FROM "Vehicle" LIMIT 1;
  IF v IS NULL THEN
    RAISE NOTICE 'RESULT=skipped';
    RETURN;
  END IF;
  BEGIN
    INSERT INTO "VehicleAllocation" (id, "vehicleId", "startsAt", "endsAt", kind, active)
      VALUES ('verify-restore-a', v, '2099-01-01 00:00', '2099-01-02 00:00', 'BLOCK', true);
    INSERT INTO "VehicleAllocation" (id, "vehicleId", "startsAt", "endsAt", kind, active)
      VALUES ('verify-restore-b', v, '2099-01-01 12:00', '2099-01-03 00:00', 'BLOCK', true);
    RAISE EXCEPTION 'overlapping allocations were accepted';
  EXCEPTION WHEN exclusion_violation THEN
    RAISE NOTICE 'RESULT=rejected';
  END;
END $$;
SQL
BEHAVIOUR="$(psql -X -v ON_ERROR_STOP=1 -At -d "$SCRATCH" -f "$WORK/overlap.sql" 2>&1 || true)"
case "$BEHAVIOUR" in
  *RESULT=rejected*) check "overlapping allocation is rejected in the restored database" "rejected" "rejected" ;;
  *RESULT=skipped*) printf '  SKIP  overlap behaviour test (no vehicles in the database)\n' ;;
  *) check "overlapping allocation is rejected in the restored database" "rejected" "$BEHAVIOUR" ;;
esac
LEFTOVER="$(q "$SCRATCH" "SELECT count(*) FROM \"VehicleAllocation\" WHERE id LIKE 'verify-restore-%'")"
check "behaviour test left no rows behind" "0" "$LEFTOVER"

printf '\n'
if [ "$FAILURES" -gt 0 ] || [ "$MISMATCH" -gt 0 ]; then
  printf 'RESTORE VERIFICATION FAILED: %s check(s) failed, %s table(s) differ\n' "$FAILURES" "$MISMATCH"
  exit 1
fi
printf 'RESTORE VERIFIED: %s tables, %s rows, dump %s bytes\n' "$TOTAL_TABLES" "$TOTAL_ROWS" "$(wc -c < "$DUMP" | tr -d ' ')"
