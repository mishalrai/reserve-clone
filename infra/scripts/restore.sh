#!/usr/bin/env bash
# Restore a custom-format dump made by backup.sh into a named target database.
#
#   restore.sh <dump-file> <target-database> [--create] [--force] [--owner <role>]
#
#   --create        create the target database when it does not exist
#   --force         allow restoring over a database that already contains objects:
#                   the "public" schema is dropped and recreated first. Without it,
#                   a non-empty target is refused and nothing is changed.
#   --owner <role>  restore as this role (SET ROLE), so it owns every object. Use the
#                   application role when connecting as a superuser.
#
# Connection: the standard libpq variables (PGHOST, PGPORT, PGUSER, PGPASSWORD or ~/.pgpass).
# The restore runs in a single transaction: it either completes or leaves the target as it was
# (apart from the schema reset that --force asks for).
#
# Exit codes: 0 restored, 1 error, 3 refused (target not empty, or missing without --create).
set -Eeuo pipefail

log() { printf '%s restore: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
fail() { log "RESTORE FAILED: $*"; exit 1; }
trap 'fail "command failed at line $LINENO"' ERR

DUMP=""
TARGET=""
CREATE=false
FORCE=false
OWNER=""
while [ $# -gt 0 ]; do
  case "$1" in
    --create) CREATE=true ;;
    --force) FORCE=true ;;
    --owner) shift; OWNER="${1:-}"; [ -n "$OWNER" ] || fail "--owner needs a role name" ;;
    -h|--help) sed -n '2,17p' "$0"; exit 0 ;;
    -*) fail "unknown option $1" ;;
    *) if [ -z "$DUMP" ]; then DUMP="$1"; elif [ -z "$TARGET" ]; then TARGET="$1"; else fail "unexpected argument $1"; fi ;;
  esac
  shift
done

[ -n "$DUMP" ] && [ -n "$TARGET" ] || fail "usage: restore.sh <dump-file> <target-database> [--create] [--force] [--owner <role>]"
[ -f "$DUMP" ] || fail "dump file not found: $DUMP"
[[ "$TARGET" =~ ^[A-Za-z0-9_]+$ ]] || fail "database name may only contain letters, digits and underscores"
[ -z "$OWNER" ] || [[ "$OWNER" =~ ^[A-Za-z0-9_]+$ ]] || fail "role name may only contain letters, digits and underscores"
case "$TARGET" in postgres|template0|template1) fail "refusing to restore into system database '$TARGET'" ;; esac
for tool in psql pg_restore createdb; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool not found on PATH"
done

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'
  else return 1
  fi
}

# Integrity before anything is touched.
if [ -f "$DUMP.sha256" ]; then
  EXPECTED="$(awk '{print $1; exit}' "$DUMP.sha256")"
  ACTUAL="$(sha256 "$DUMP")" || fail "no sha256 tool (sha256sum or shasum) found"
  [ "$EXPECTED" = "$ACTUAL" ] || fail "checksum mismatch for $DUMP (expected $EXPECTED, got $ACTUAL)"
  log "checksum ok"
else
  log "warning: no $DUMP.sha256 next to the dump; integrity not checked"
fi
pg_restore --list "$DUMP" >/dev/null || fail "$DUMP is not a readable custom-format dump"

q() { psql -X -v ON_ERROR_STOP=1 -At -d "$1" -c "$2"; }

EXISTS="$(q postgres "SELECT 1 FROM pg_database WHERE datname = '$TARGET'")"
if [ "$EXISTS" != "1" ]; then
  if [ "$CREATE" != true ]; then
    log "REFUSED: database '$TARGET' does not exist (pass --create to create it)"
    exit 3
  fi
  if [ -n "$OWNER" ]; then createdb --owner="$OWNER" "$TARGET"; else createdb "$TARGET"; fi
  log "created database '$TARGET'"
fi

# Anything a user could have put there counts: tables, views, sequences, types, functions.
OBJECTS_SQL="
  SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_'
             AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f'))
       + (SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
           WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_'
             AND t.typtype = 'e')"
OBJECTS="$(q "$TARGET" "$OBJECTS_SQL")"
if [ "$OBJECTS" != "0" ]; then
  if [ "$FORCE" != true ]; then
    log "REFUSED: database '$TARGET' is not empty ($OBJECTS objects). Nothing was changed."
    log "Restore into a new database, or pass --force to replace its contents."
    exit 3
  fi
  OTHER="$(q "$TARGET" "SELECT count(*) FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public') AND nspname !~ '^pg_'")"
  [ "$OTHER" = "0" ] || fail "'$TARGET' has schemas other than public; clear it by hand before restoring"
  log "--force: replacing the contents of '$TARGET' ($OBJECTS objects)"
  psql -X -v ON_ERROR_STOP=1 -q -d "$TARGET" <<'SQL'
BEGIN;
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
ALTER SCHEMA public OWNER TO pg_database_owner;
GRANT USAGE ON SCHEMA public TO PUBLIC;
COMMIT;
SQL
fi

log "restoring $DUMP into '$TARGET'${OWNER:+ as role $OWNER}"
ARGS=(--dbname="$TARGET" --no-owner --no-acl --exit-on-error --single-transaction)
[ -z "$OWNER" ] || ARGS+=(--role="$OWNER")
pg_restore "${ARGS[@]}" "$DUMP"

TABLES="$(q "$TARGET" "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")"
[ "$TABLES" -gt 0 ] || fail "restore finished but '$TARGET' has no tables"
log "restored: $TABLES tables in '$TARGET'"
