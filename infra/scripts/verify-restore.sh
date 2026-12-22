#!/usr/bin/env bash
# Restore drill: back up a source database, restore the dump into a fresh scratch database,
# and prove the copy is complete:
#   - every table has the same number of rows as the source;
#   - the migrations table came across, with every migration finished;
#   - the btree_gist extension and the "VehicleAllocation_no_overlap" exclusion constraint
#     exist with the same definition, and the constraint really rejects an overlap;
#   - the same number of constraints, indexes, enum types and triggers exist.
# The scratch database and the temporary dump are removed afterwards, pass or fail.
#
#   verify-restore.sh <source-database>
#
# Privilege (security finding SF-35). A dump is a program: restoring it runs whatever SQL it
# holds, and the restored database carries functions and triggers that run when it is used.
# So nothing from the dump is ever executed as the administrator:
#   - the connecting role (standard libpq variables; the cluster administrator in the compose
#     file) only reads the source, takes the dump, and manages the drill role;
#   - the restore, every check against the restored copy, and the behaviour test run on a
#     separate connection authenticated as a dedicated role that is NOT a superuser and has
#     CREATEDB and nothing else. The script refuses to continue if that role is a superuser,
#     can create roles, can replicate, bypasses row security or is a member of any other role,
#     and it confirms the role cannot read the source database.
#
# The drill role:
#   default               a temporary role is created for this run with a random one-time
#                         password and dropped afterwards. The connecting role must be allowed
#                         to create roles (a superuser or CREATEROLE).
#   RESTORE_DRILL_ROLE    use this existing role instead; it is never created or dropped here.
#                         Prerequisite, once, as an administrator:
#                           CREATE ROLE sawari_restore_drill LOGIN NOSUPERUSER CREATEDB
#                             NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '...';
#   RESTORE_DRILL_PASSWORD  its password, when the server asks for one and ~/.pgpass has none.
#
#   KEEP_SCRATCH=true   leave the scratch database, its temporary role and the dump in place
#                       for inspection (drop the database, then the role, by hand afterwards)
#
# Exit codes: 0 verified, 1 a check failed or an error occurred, 2 the source changed while
# it was being dumped (run again at a quieter moment).
set -Eeuo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
log() { printf '%s verify-restore: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }

SRC="${1:-}"
[ -n "$SRC" ] || { log "usage: verify-restore.sh <source-database>"; exit 1; }
[[ "$SRC" =~ ^[A-Za-z0-9_]+$ ]] || { log "database name may only contain letters, digits and underscores"; exit 1; }

STAMP="$(date -u +%Y%m%d%H%M%S)_$$"
SCRATCH="$(printf '%s' "$SRC" | cut -c1-30)_rv_$STAMP"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/sawari-verify-restore.XXXXXX")"
FAILURES=0

DRILL_ROLE="${RESTORE_DRILL_ROLE:-}"
DRILL_PASSWORD="${RESTORE_DRILL_PASSWORD:-}"
ROLE_CREATED=false
[ -z "$DRILL_ROLE" ] || [[ "$DRILL_ROLE" =~ ^[A-Za-z0-9_]+$ ]] || { log "role name may only contain letters, digits and underscores"; exit 1; }
[ -z "$DRILL_PASSWORD" ] || [[ "$DRILL_PASSWORD" != *$'\n'* ]] || { log "RESTORE_DRILL_PASSWORD must be a single line"; exit 1; }

# Run a command on a connection of its own, authenticated as the drill role. The
# administrator's password is never passed along.
as_drill() {
  if [ -n "$DRILL_PASSWORD" ]; then
    PGUSER="$DRILL_ROLE" PGPASSWORD="$DRILL_PASSWORD" "$@"
  else
    ( unset PGPASSWORD; PGUSER="$DRILL_ROLE" "$@" )
  fi
}

cleanup() {
  local code=$?
  trap - EXIT
  if [ "${KEEP_SCRATCH:-false}" = true ]; then
    log "KEEP_SCRATCH=true: leaving database '$SCRATCH' and $WORK"
    [ "$ROLE_CREATED" != true ] || log "KEEP_SCRATCH=true: leaving temporary role '$DRILL_ROLE', which owns it (it can no longer log in after 6 hours)"
  else
    local dropped=true
    if [ -n "$DRILL_ROLE" ] && as_drill dropdb --if-exists "$SCRATCH" >/dev/null 2>&1; then :
    elif dropdb --if-exists "$SCRATCH" >/dev/null 2>&1; then :
    else dropped=false; log "warning: could not drop scratch database '$SCRATCH'"; fi
    if [ "$ROLE_CREATED" = true ]; then
      if [ "$dropped" = true ] && psql -X -q -v ON_ERROR_STOP=1 -d postgres -c "DROP ROLE IF EXISTS \"$DRILL_ROLE\"" >/dev/null 2>&1; then
        log "dropped temporary role '$DRILL_ROLE'"
      else
        log "warning: could not drop temporary role '$DRILL_ROLE'; drop it by hand"
      fi
    fi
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
  UNION ALL SELECT 'triggers', count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal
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

# ── The drill role ───────────────────────────────────────────────────────────────────
ROLE_SQL="SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolcanlogin,
                 (SELECT count(*) FROM pg_auth_members m WHERE m.member = r.oid)
          FROM pg_roles r WHERE rolname = '%s'"
if [ -z "$DRILL_ROLE" ]; then
  DRILL_ROLE="sawari_rv_$STAMP"
  # 24 random bytes as hex: safe to place in SQL and in a connection string.
  DRILL_PASSWORD="$(od -An -tx1 -N24 /dev/urandom | tr -d ' \n')"
  [ "${#DRILL_PASSWORD}" -eq 48 ] || { log "VERIFY FAILED: could not generate a password for the drill role"; exit 1; }
  # Sent on standard input, so the password never appears in a process list. The role expires
  # by itself if this script is killed before it can drop it.
  psql -X -q -v ON_ERROR_STOP=1 -d postgres >/dev/null <<SQL
CREATE ROLE "$DRILL_ROLE" LOGIN NOSUPERUSER CREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT
  CONNECTION LIMIT 8 PASSWORD '$DRILL_PASSWORD';
DO \$\$ BEGIN EXECUTE format('ALTER ROLE %I VALID UNTIL %L', '$DRILL_ROLE', now() + interval '6 hours'); END \$\$;
SQL
  ROLE_CREATED=true
  log "created temporary role '$DRILL_ROLE' (not a superuser; CREATEDB only)"
else
  log "using existing role '$DRILL_ROLE' for the restore"
fi
# shellcheck disable=SC2059
ATTRS="$(q postgres "$(printf "$ROLE_SQL" "$DRILL_ROLE")")"
[ -n "$ATTRS" ] || { log "VERIFY FAILED: role '$DRILL_ROLE' does not exist (see RESTORE_DRILL_ROLE in this script's header)"; exit 1; }
if [ "$ATTRS" != "f t f f f t 0" ]; then
  log "VERIFY FAILED: role '$DRILL_ROLE' must be LOGIN NOSUPERUSER CREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS and a member of no other role"
  log "  found (superuser createdb createrole replication bypassrls login memberships): $ATTRS"
  exit 1
fi
# What the server says about the session we will actually restore in, not what we asked for.
WHOAMI="$(as_drill q postgres "SELECT current_user, session_user, current_setting('is_superuser')")" \
  || { log "VERIFY FAILED: cannot connect as '$DRILL_ROLE' (set RESTORE_DRILL_PASSWORD or ~/.pgpass)"; exit 1; }
[ "$WHOAMI" = "$DRILL_ROLE $DRILL_ROLE off" ] || { log "VERIFY FAILED: expected a non-superuser session as '$DRILL_ROLE', got: $WHOAMI"; exit 1; }
log "restore and checks run as: $WHOAMI (current_user session_user is_superuser)"

# restore.sh itself is unchanged; it is simply run on the drill role's connection, so the
# scratch database is created, owned and filled by that role.
as_drill "$HERE/restore.sh" "$DUMP" "$SCRATCH" --create

RESTORED="$(as_drill q "$SCRATCH" "$COUNTS_SQL")"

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
DST_MIG="$(as_drill q "$SCRATCH" "$MIGRATIONS_SQL")"
check "_prisma_migrations identical ($(printf '%s\n' "$SRC_MIG" | grep -c . || true) migrations)" "$SRC_MIG" "$DST_MIG"
UNFINISHED="$(printf '%s\n' "$DST_MIG" | grep -c ' f$' || true)"
check "every migration finished and not rolled back" "0" "$UNFINISHED"

SRC_CON="$(q "$SRC" "$CONSTRAINT_SQL")"
DST_CON="$(as_drill q "$SCRATCH" "$CONSTRAINT_SQL")"
check "VehicleAllocation_no_overlap exclusion constraint present with the same definition" "$SRC_CON" "$DST_CON"
[ -z "$DST_CON" ] || printf '        %s\n' "$DST_CON"

check "constraint, index, enum, trigger and extension counts identical" "$(q "$SRC" "$STRUCTURE_SQL")" "$(as_drill q "$SCRATCH" "$STRUCTURE_SQL")"
as_drill q "$SCRATCH" "$STRUCTURE_SQL" | sed 's/^/        /'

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
BEHAVIOUR="$(as_drill psql -X -v ON_ERROR_STOP=1 -At -d "$SCRATCH" -f "$WORK/overlap.sql" 2>&1 || true)"
case "$BEHAVIOUR" in
  *RESULT=rejected*) check "overlapping allocation is rejected in the restored database" "rejected" "rejected" ;;
  *RESULT=skipped*) printf '  SKIP  overlap behaviour test (no vehicles in the database)\n' ;;
  *) check "overlapping allocation is rejected in the restored database" "rejected" "$BEHAVIOUR" ;;
esac
LEFTOVER="$(as_drill q "$SCRATCH" "SELECT count(*) FROM \"VehicleAllocation\" WHERE id LIKE 'verify-restore-%'")"
check "behaviour test left no rows behind" "0" "$LEFTOVER"

# Privilege: the restored copy belongs to the drill role, and that role has no way into the source.
OWNER="$(q postgres "SELECT r.rolname, r.rolsuper FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba WHERE d.datname = '$SCRATCH'")"
check "restored database is owned by the non-superuser drill role ($DRILL_ROLE)" "$DRILL_ROLE f" "$OWNER"
SUPER_OWNED="$(q "$SCRATCH" "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_roles r ON r.oid = c.relowner WHERE n.nspname = 'public' AND r.rolname <> '$DRILL_ROLE'")"
check "every restored table, index and sequence is owned by the drill role" "0" "$SUPER_OWNED"
if as_drill q "$SRC" 'SELECT count(*) FROM "_prisma_migrations"' >/dev/null 2>&1; then
  check "drill role cannot read the source database" "denied" "readable"
else
  check "drill role cannot read the source database" "denied" "denied"
fi

printf '\n'
if [ "$FAILURES" -gt 0 ] || [ "$MISMATCH" -gt 0 ]; then
  printf 'RESTORE VERIFICATION FAILED: %s check(s) failed, %s table(s) differ\n' "$FAILURES" "$MISMATCH"
  exit 1
fi
printf 'RESTORE VERIFIED: %s tables, %s rows, dump %s bytes; restored and checked as non-superuser role %s\n' "$TOTAL_TABLES" "$TOTAL_ROWS" "$(wc -c < "$DUMP" | tr -d ' ')" "$DRILL_ROLE"
