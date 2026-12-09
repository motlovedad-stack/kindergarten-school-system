#!/usr/bin/env bash
# Tries the multi-school Phase 3 database rules on a throwaway local Postgres database that imitates
# Supabase (roles anon / authenticated / service_role and auth.uid()). Never connects to Supabase.
#   PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres bash scripts/test-school-rls.sh
set -euo pipefail
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
cd "$(dirname "$0")/.."
DB=${TEST_DB:-school_rls_test}
fails=0
q() { psql -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }

dropdb --if-exists "$DB" >/dev/null 2>&1; createdb "$DB"
q -f supabase/tests/local-supabase-stub.sql >/dev/null
q -f supabase/migrations/20261208000000_app_tables.sql >/dev/null
q -f supabase/migrations/20261209000000_schools.sql >/dev/null

# Two schools. School 1: principal P1, admin AD1, teacher T1 (class C1, student S1), teacher T1b (class C2, student S2).
# School 2: principal P2, teacher T2 (class C3, student S3). Person M is principal at school 2 and teacher at school 1.
q <<'SQL' >/dev/null
insert into schools (school_id, name, code) values ('SCH-2', 'Second', 'second');
insert into users (user_id, auth_user_id, username, role, staff_id, account_status, school_id) values
 ('U-P1', '00000000-0000-0000-0000-0000000000a1', 'p1', 'principal', 'S-P1', 'active', 'SCH-1'),
 ('U-AD1','00000000-0000-0000-0000-0000000000a2', 'ad1', 'admin', 'S-AD1', 'active', 'SCH-1'),
 ('U-T1', '00000000-0000-0000-0000-0000000000a3', 't1', 'teacher', 'S-T1', 'active', 'SCH-1'),
 ('U-T1b','00000000-0000-0000-0000-0000000000a4', 't1b', 'teacher', 'S-T1b', 'active', 'SCH-1'),
 ('U-P2', '00000000-0000-0000-0000-0000000000b1', 'p2', 'principal', 'S-P2', 'active', 'SCH-2'),
 ('U-T2', '00000000-0000-0000-0000-0000000000b2', 't2', 'teacher', 'S-T2', 'active', 'SCH-2'),
 ('U-M1', '00000000-0000-0000-0000-0000000000c1', 'm', 'teacher', 'S-M1', 'active', 'SCH-1'),
 ('U-M2', '00000000-0000-0000-0000-0000000000c1', 'm', 'principal', 'S-M2', 'active', 'SCH-2');
insert into staff (staff_id, full_name, role, employment_status, hourly_rate, school_id) values
 ('S-P1','P1','principal','active',0,'SCH-1'), ('S-AD1','AD1','admin','active',0,'SCH-1'),
 ('S-T1','T1','teacher','active',100,'SCH-1'), ('S-T1b','T1b','teacher','active',100,'SCH-1'),
 ('S-P2','P2','principal','active',0,'SCH-2'), ('S-T2','T2','teacher','active',100,'SCH-2'),
 ('S-M1','M','teacher','active',100,'SCH-1'), ('S-M2','M','principal','active',0,'SCH-2');
insert into classes (class_id, class_name, assigned_teacher, status, school_id) values
 ('C1','One','S-T1','active','SCH-1'), ('C2','Two','S-T1b','active','SCH-1'), ('C3','Three','S-T2','active','SCH-2');
insert into students (student_id, full_name, class_id, status, school_id) values
 ('S1','Kid1','C1','active','SCH-1'), ('S2','Kid2','C2','active','SCH-1'), ('S3','Kid3','C3','active','SCH-2');
insert into student_attendance (id, student_id, class_id, date, status, marked_by, school_id) values
 ('SA1','S1','C1','2026-01-01','present','S-T1','SCH-1'), ('SA3','S3','C3','2026-01-01','present','S-T2','SCH-2');
insert into attendance (attendance_id, staff_id, attendance_date, clock_in_timestamp, approval_status, source, school_id) values
 ('A-T1','S-T1','2026-01-01','2026-01-01T01:00:00Z','pending','self','SCH-1'),
 ('A-T1b','S-T1b','2026-01-01','2026-01-01T01:00:00Z','pending','self','SCH-1'),
 ('A-T2','S-T2','2026-01-01','2026-01-01T01:00:00Z','pending','self','SCH-2');
insert into invoices (id, student_id, class_id, billing_month, school_id) values ('I1','S1','C1','2026-01','SCH-1'), ('I3','S3','C3','2026-01','SCH-2');
insert into payroll_summary (payroll_id, staff_id, school_id) values ('PY1','S-T1','SCH-1'), ('PY2','S-T2','SCH-2');
insert into school_settings (setting_id, setting_name, setting_value, school_id) values ('ST1','school_name','One','SCH-1'), ('ST2','school_name','Two','SCH-2');
insert into admin_audit_log (audit_id, entity_type, action, changed_by, school_id) values ('AL1','x','y','U-P1','SCH-1'), ('AL2','x','y','U-P2','SCH-2');
SQL

q -f supabase/migrations/20261210000000_school_rls.sql >/dev/null
echo "ok - rules applied"

declare -A SUB=( [P1]=a1 [AD1]=a2 [T1]=a3 [T1b]=a4 [P2]=b1 [T2]=b2 [M]=c1 )
# as WHO SQL -> prints the result of SQL run as that person (role authenticated)
as() {
  local who=$1; shift
  local sub="00000000-0000-0000-0000-0000000000${SUB[$who]}"
  psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" <<SQL 2>&1
begin;
select set_config('request.jwt.claims', '{"sub":"$sub","role":"authenticated"}', true);
set local role authenticated;
$*;
rollback;
SQL
}
val() { as "$@" | tail -n 1; }
expect() { # expect NAME EXPECTED ACTUAL
  if [ "$2" = "$3" ]; then echo "ok - $1"; else echo "FAIL - $1 (expected '$2', got '$3')"; fails=$((fails+1)); fi
}
denied() { # denied NAME WHO SQL
  local out; out=$(as "$2" "$3" || true)
  if grep -qE "not allowed|row-level security|permission denied|only a principal|cannot be changed" <<<"$out"; then echo "ok - $1"; else echo "FAIL - $1 (was allowed: $out)"; fails=$((fails+1)); fi
}
now_iso() { date -u +%Y-%m-%dT%H:%M:%S.000Z; }
ago_iso() { date -u -d "$1" +%Y-%m-%dT%H:%M:%S.000Z; }
TODAY_VN=$(TZ=Asia/Ho_Chi_Minh date +%F)

echo "# School separation"
expect "school 2 principal sees only school 2 students" "S3" "$(val P2 "select string_agg(student_id, ',' order by 1) from students")"
expect "school 1 principal sees only school 1 students" "S1,S2" "$(val P1 "select string_agg(student_id, ',' order by 1) from students")"
expect "school 2 principal sees only school 2 invoices" "I3" "$(val P2 "select string_agg(id, ',') from invoices")"
expect "school 2 principal sees only school 2 schools row" "SCH-2" "$(val P2 "select string_agg(school_id, ',') from schools")"
expect "school 2 principal cannot update a school 1 student (0 rows)" "0" "$(val P2 "with u as (update students set full_name='x' where student_id='S1' returning 1) select count(*) from u")"
denied "school 2 principal cannot insert into school 1" P2 "insert into students (student_id, school_id) values ('SX','SCH-1')"
denied "nobody can move a row to another school" P2 "update students set school_id='SCH-1' where student_id='S3'"
expect "a person in two schools sees both schools' rows they are allowed (teacher at 1: none of C1/C2; principal at 2: S3)" "S3" "$(val M "select string_agg(student_id, ',' order by 1) from students")"
expect "nobody can delete" "permission denied for table students" "$(as P1 "delete from students where student_id='S1'" | grep -o 'permission denied for table students' | head -1)"
out=$(psql -X -qtA -d "$DB" -c "begin; set local role anon; select count(*) from students; rollback;" 2>&1 || true)
expect "the signed-out key reads nothing" "yes" "$(grep -q 'permission denied' <<<"$out" && echo yes || echo no)"

echo "# Teachers"
expect "teacher sees only their class's students" "S1" "$(val T1 "select string_agg(student_id, ',') from students")"
expect "teacher sees only their own classes" "C1" "$(val T1 "select string_agg(class_id, ',') from classes")"
expect "teacher sees only their own staff record" "S-T1" "$(val T1 "select string_agg(staff_id, ',') from staff")"
expect "teacher sees only their own attendance" "A-T1" "$(val T1 "select string_agg(attendance_id, ',') from attendance")"
expect "teacher sees only their own account" "U-T1" "$(val T1 "select string_agg(user_id, ',') from users")"
expect "teacher sees no invoices" "0" "$(val T1 "select count(*) from invoices")"
expect "teacher sees no payroll" "0" "$(val T1 "select count(*) from payroll_summary")"
expect "teacher sees no audit log" "0" "$(val T1 "select count(*) from admin_audit_log")"
expect "teacher sees their school's settings only" "One" "$(val T1 "select string_agg(setting_value, ',') from school_settings")"
expect "teacher can clock in now" "1" "$(val T1 "with i as (insert into attendance (attendance_id, staff_id, attendance_date, clock_in_timestamp, approval_status, source, school_id) values ('A-N','S-T1','$TODAY_VN','$(now_iso)','pending','self','SCH-1') returning 1) select count(*) from i")"
denied "teacher cannot clock in for two hours ago" T1 "insert into attendance (attendance_id, staff_id, attendance_date, clock_in_timestamp, approval_status, source, school_id) values ('A-X','S-T1','$TODAY_VN','$(ago_iso '2 hours ago')','pending','self','SCH-1')"
denied "teacher cannot insert an already-approved record" T1 "insert into attendance (attendance_id, staff_id, attendance_date, clock_in_timestamp, approval_status, source, school_id) values ('A-X','S-T1','$TODAY_VN','$(now_iso)','approved','self','SCH-1')"
denied "teacher cannot clock in for a colleague" T1 "insert into attendance (attendance_id, staff_id, attendance_date, clock_in_timestamp, approval_status, source, school_id) values ('A-X','S-T1b','$TODAY_VN','$(now_iso)','pending','self','SCH-1')"
IN=$(ago_iso '61 minutes ago')
psql -X -qtA -d "$DB" -c "update attendance set clock_in_timestamp='$IN' where attendance_id='A-T1'" >/dev/null
expect "teacher can clock out now on an open record" "1" "$(val T1 "with u as (update attendance set clock_out_timestamp='$(now_iso)', total_working_minutes=61, clock_out_status='outside_radius', approval_status='pending' where attendance_id='A-T1' returning 1) select count(*) from u")"
denied "teacher cannot approve their own unverified record" T1 "update attendance set clock_out_timestamp='$(now_iso)', total_working_minutes=61, approval_status='approved' where attendance_id='A-T1'"
denied "teacher cannot clock out at a made-up time" T1 "update attendance set clock_out_timestamp='$(ago_iso '30 minutes ago')', total_working_minutes=31 where attendance_id='A-T1'"
denied "teacher cannot inflate worked minutes" T1 "update attendance set clock_out_timestamp='$(now_iso)', total_working_minutes=500 where attendance_id='A-T1'"
denied "teacher cannot move their clock-in time" T1 "update attendance set clock_in_timestamp='$(ago_iso '9 hours ago')', clock_out_timestamp='$(now_iso)', total_working_minutes=540 where attendance_id='A-T1'"
expect "teacher can take attendance for their class today" "1" "$(val T1 "with i as (insert into student_attendance (id, student_id, class_id, date, status, marked_by, school_id) values ('SAN','S1','C1','$TODAY_VN','present','S-T1','SCH-1') returning 1) select count(*) from i")"
denied "teacher cannot take attendance for another class" T1 "insert into student_attendance (id, student_id, class_id, date, status, marked_by, school_id) values ('SAX','S2','C2','$TODAY_VN','present','S-T1','SCH-1')"
denied "teacher cannot record a student under the wrong class" T1 "insert into student_attendance (id, student_id, class_id, date, status, marked_by, school_id) values ('SAX','S2','C1','$TODAY_VN','present','S-T1','SCH-1')"
denied "teacher cannot back-date attendance beyond 7 days" T1 "insert into student_attendance (id, student_id, class_id, date, status, marked_by, school_id) values ('SAX','S1','C1','$(TZ=Asia/Ho_Chi_Minh date -d '10 days ago' +%F)','present','S-T1','SCH-1')"
denied "teacher cannot record in a colleague's name" T1 "insert into student_attendance (id, student_id, class_id, date, status, marked_by, school_id) values ('SAX','S1','C1','$TODAY_VN','present','S-T1b','SCH-1')"
denied "teacher cannot make themselves principal" T1 "update users set role='principal' where user_id='U-T1'"
expect "teacher can clear their own 'must change password' flag" "1" "$(psql -X -qtA -d "$DB" -c "update users set must_change_password=true where user_id='U-T1'" >/dev/null; val T1 "with u as (update users set must_change_password=false, updated_at='now' where user_id='U-T1' returning 1) select count(*) from u")"
expect "teacher cannot change the school settings (0 rows)" "0" "$(val T1 "with u as (update school_settings set setting_value='Hacked' where setting_id='ST1' returning 1) select count(*) from u")"
denied "teacher cannot write an audit entry in someone else's name" T1 "insert into admin_audit_log (audit_id, entity_type, action, changed_by, school_id) values ('ALX','x','y','U-P1','SCH-1')"
expect "teacher can write an audit entry in their own name" "1" "$(val T1 "with i as (insert into admin_audit_log (audit_id, entity_type, action, changed_by, school_id) values ('ALN','student_attendance','save','U-T1','SCH-1') returning 1) select count(*) from i")"

echo "# Admins and principals"
denied "an admin cannot create a principal account" AD1 "insert into users (user_id, role, school_id) values ('U-X','principal','SCH-1')"
denied "an admin cannot change a principal's account" AD1 "update users set email='x@x' where user_id='U-P1'"
expect "an admin can create a teacher account" "1" "$(val AD1 "with i as (insert into users (user_id, role, school_id) values ('U-X','teacher','SCH-1') returning 1) select count(*) from i")"
expect "a principal can create a principal account" "1" "$(val P1 "with i as (insert into users (user_id, role, school_id) values ('U-X','principal','SCH-1') returning 1) select count(*) from i")"
expect "an admin can edit any attendance at their school" "1" "$(val AD1 "with u as (update attendance set approval_status='approved' where attendance_id='A-T1b' returning 1) select count(*) from u")"
expect "the server's master key is not limited by the rules" "3" "$(psql -X -qtA -d "$DB" -c "begin; set local role service_role; select count(*) from students; rollback;" | tail -n 1)"

echo "# Undo"
q -f supabase/rollback/20261210000000_school_rls_down.sql >/dev/null
expect "undo removes every rule" "0" "$(psql -X -qtA -d "$DB" -c "select count(*) from pg_policies where schemaname='public'")"
out=$(as P1 "select count(*) from students" || true)
expect "after undo a signed-in login reads nothing again" "yes" "$(grep -q 'permission denied' <<<"$out" && echo yes || echo no)"
q -f supabase/migrations/20261210000000_school_rls.sql >/dev/null
q -f supabase/migrations/20261210000000_school_rls.sql >/dev/null
expect "rules can be re-applied, twice" "S3" "$(val P2 "select string_agg(student_id, ',') from students")"

[ -n "${KEEP_DB:-}" ] || dropdb "$DB"
if [ "$fails" -gt 0 ]; then echo "$fails check(s) failed"; exit 1; fi
echo "All checks passed."
