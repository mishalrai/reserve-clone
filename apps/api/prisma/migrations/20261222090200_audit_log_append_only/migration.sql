-- The audit log is append-only. Rows may be inserted; changing or removing one is refused for
-- every role, including the application's own, so a bug or a hijacked request cannot rewrite
-- history through the API's database connection.
--
-- Limits, stated plainly: a row trigger does not fire for TRUNCATE (the test harness relies on
-- that), and the table's owner or a superuser can still drop the trigger. Closing that needs the
-- application to connect as a role that does not own the table.
CREATE FUNCTION "audit_log_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only: % is not allowed', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER "AuditLog_append_only"
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION "audit_log_append_only"();
