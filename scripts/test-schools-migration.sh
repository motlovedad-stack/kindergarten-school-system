#!/usr/bin/env bash
# Tries the multi-school Phase 1 database change on a throwaway local Postgres database.
# It never connects to Supabase. Needs psql and a local Postgres server.
#   PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres bash scripts/test-schools-migration.sh
set -euo pipefail
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
cd "$(dirname "$0")/.."
DB=${TEST_DB:-schools_migration_test}
q() { psql -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
val() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
fail() { echo "FAIL: $*"; exit 1; }
ok() { echo "ok - $*"; }

dropdb --if-exists "$DB" >/dev/null && createdb "$DB"
q -f supabase/migrations/20261208000000_app_tables.sql >/dev/null

# Fake data shaped like the live school (no real people).
q <<'SQL' >/dev/null
insert into users (user_id, auth_user_id, email, username, role, staff_id, account_status) values
 ('USR-A','00000000-0000-0000-0000-00000000000a','owner@example.com','owner','principal','STF-A','active'),
 ('USR-B','00000000-0000-0000-0000-00000000000b','','teacher1','teacher','STF-B','active'),
 ('USR-C','','','','teacher','STF-C','disabled');
insert into staff (staff_id, full_name, role, employment_status) values
 ('STF-A','Owner','principal','active'),('STF-B','Teacher One','teacher','active'),('STF-C','Teacher Two','teacher','inactive');
insert into attendance (attendance_id, staff_id, attendance_date, clock_in_latitude) values
 ('ATT-1','STF-A','2026-12-08',10.88),('ATT-2','STF-B','2026-12-08',null);
insert into attendance_audit_log (audit_id, attendance_id, action) values ('AUD-1','ATT-1','clock_in');
insert into admin_audit_log (audit_id, entity_type, entity_id, action) values ('ADM-1','staff','STF-B','create');
insert into classes (class_id, class_name, default_tuition_fee) values ('CLS-1','A1',3500000);
insert into students (student_id, full_name, class_id, custom_tuition_fee) values ('STU-1','Kid One','CLS-1',null),('STU-2','Kid Two','CLS-1',3000000);
insert into student_attendance (id, student_id, class_id, date, status) values ('SAT-1','STU-1','CLS-1','2026-12-08','present');
insert into invoices (id, student_id, class_id, billing_month, total_amount) values ('INV-1','STU-1','CLS-1','2026-12',3500000);
insert into school_settings (setting_id, setting_name, setting_value) values ('SET-1','school_name','Sunflower Kids'),('SET-2','attendance_radius_m','150');
insert into payroll_summary (payroll_id, staff_id) values ('PAY-1','STF-A');
SQL

TABLES="users staff attendance attendance_audit_log admin_audit_log students classes student_attendance invoices school_settings payroll_summary"
snapshot() { for t in $TABLES; do val "select md5(coalesce(string_agg(row_to_json(x)::text, '|' order by 1), '')) from (select * from $t) x"; done; }
# Snapshot of the original columns only, so it can be compared after the change.
BEFORE=$(snapshot)

# 1. Apply the change.
q -f supabase/migrations/20261209000000_schools.sql >/dev/null
ok "migration applied"

# 2. Every row is in School #1, none without a school.
bad=$(val "select count(*) from (values $(for t in $TABLES; do printf "(%s)," "(select count(*) from $t where school_id is distinct from 'SCH-1')"; done | sed 's/,$//')) v(n) where n > 0")
[ "$bad" = 0 ] || fail "some rows are not in SCH-1"
ok "all existing rows labelled SCH-1"
q -f supabase/checks/schools_backfill_check.sql
[ "$(val "select name from schools where school_id='SCH-1'")" = "Sunflower Kids" ] || fail "School #1 name not taken from settings"
ok "School #1 takes its name from the saved setting"

# 3. Today's app writes rows without school_id: they must still work and land in School #1.
q -c "insert into students (student_id, full_name) values ('STU-3','Kid Three')" >/dev/null
[ "$(val "select school_id from students where student_id='STU-3'")" = "SCH-1" ] || fail "default school not applied"
q -c "update students set full_name='Kid Three B' where student_id='STU-3'" >/dev/null
ok "rows written without a school still go to School #1 (live app unaffected)"

# 4. A second school can reuse usernames and settings; the same school cannot.
q -c "insert into schools (school_id, name, code) values ('SCH-2','Second School','second')" >/dev/null
q -c "insert into users (user_id, auth_user_id, username, role, school_id) values ('USR-X','00000000-0000-0000-0000-00000000000a','Teacher1','teacher','SCH-2')" >/dev/null
q -c "insert into school_settings (setting_id, setting_name, setting_value, school_id) values ('SET-X','school_name','Second School','SCH-2')" >/dev/null
ok "same username, same login and same setting name allowed in a different school"
if q -c "insert into users (user_id, username, role) values ('USR-Y','TEACHER1','teacher')" 2>/dev/null; then fail "duplicate username allowed in one school"; fi
if q -c "insert into users (user_id, auth_user_id, role) values ('USR-Z','00000000-0000-0000-0000-00000000000a','teacher')" 2>/dev/null; then fail "same login twice in one school allowed"; fi
if q -c "insert into school_settings (setting_id, setting_name) values ('SET-Y','school_name')" 2>/dev/null; then fail "duplicate setting allowed"; fi
if q -c "insert into students (student_id, school_id) values ('STU-9','SCH-404')" 2>/dev/null; then fail "unknown school allowed"; fi
if q -c "delete from schools where school_id='SCH-1'" 2>/dev/null; then fail "school with data could be deleted"; fi
ok "duplicates inside one school, unknown schools and deleting a school with data are refused"

# 5. Undo refuses while a second school has data.
if q -f supabase/rollback/20261209000000_schools_down.sql 2>/dev/null; then fail "undo ran with a second school present"; fi
ok "undo refuses while another school has data"
q -c "delete from users where school_id='SCH-2'; delete from school_settings where school_id='SCH-2'; delete from schools where school_id='SCH-2'; delete from students where student_id='STU-3'" >/dev/null

# 6. Running the change twice is harmless.
q -f supabase/migrations/20261209000000_schools.sql >/dev/null
[ "$(val "select count(*) from schools")" = 1 ] || fail "second run duplicated School #1"
ok "running the change twice is harmless"

# 7. Undo, and the data is exactly as before.
q -f supabase/rollback/20261209000000_schools_down.sql >/dev/null
[ "$(val "select count(*) from information_schema.columns where table_schema='public' and column_name='school_id'")" = 0 ] || fail "school_id still present"
[ "$(val "select to_regclass('public.schools') is null")" = t ] || fail "schools table still present"
AFTER=$(snapshot)
[ "$BEFORE" = "$AFTER" ] || fail "data changed after undo"
ok "undo removes everything and leaves the original data identical"

# 8. And it can be applied again after an undo.
q -f supabase/migrations/20261209000000_schools.sql >/dev/null
ok "change can be re-applied after undo"

dropdb "$DB"
echo "All checks passed."
