#!/usr/bin/env bash
# Tries the courses and timetable database change (step 1, tables only) on a throwaway local Postgres
# database that imitates Supabase (roles anon / authenticated / service_role and auth.uid()).
# It never connects to Supabase. Needs psql and a local Postgres server.
#   PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres bash scripts/test-courses-migration.sh
set -euo pipefail
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
cd "$(dirname "$0")/.."
DB=${TEST_DB:-courses_migration_test}
MIGRATION=supabase/migrations/20261212000000_courses.sql
UNDO=supabase/rollback/20261212000000_courses_down.sql
fails=0
q() { psql -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
sql() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
expect() { # expect NAME EXPECTED ACTUAL
  if [ "$2" = "$3" ]; then echo "ok - $1"; else echo "FAIL - $1 (expected '$2', got '$3')"; fails=$((fails+1)); fi
}
refused() { # refused NAME SQL (run with the server's master key)
  if q -c "$2" >/dev/null 2>&1; then echo "FAIL - $1 (was allowed)"; fails=$((fails+1)); else echo "ok - $1"; fi
}

dropdb --if-exists "$DB" >/dev/null 2>&1; createdb "$DB"
q -f supabase/tests/local-supabase-stub.sql >/dev/null
q -f supabase/migrations/20261208000000_app_tables.sql >/dev/null
q -f supabase/migrations/20261209000000_schools.sql >/dev/null

# Fake data shaped like the live kindergarten (no real people), plus a second school.
# School 1: principal P1, teacher T1 (homeroom class C1 with S1, S2), teacher T1b (class C2 with S4).
#   S3 has no class, S5 points at a class that does not exist, S4 is inactive.
# School 2: principal P2, teacher T2 (class C3 with S6).
q <<'SQL' >/dev/null
insert into schools (school_id, name, code) values ('SCH-2', 'Second', 'second');
insert into users (user_id, auth_user_id, username, role, staff_id, account_status, school_id) values
 ('U-P1', '00000000-0000-0000-0000-0000000000a1', 'p1', 'principal', 'S-P1', 'active', 'SCH-1'),
 ('U-T1', '00000000-0000-0000-0000-0000000000a3', 't1', 'teacher', 'S-T1', 'active', 'SCH-1'),
 ('U-T1b','00000000-0000-0000-0000-0000000000a4', 't1b', 'teacher', 'S-T1b', 'active', 'SCH-1'),
 ('U-P2', '00000000-0000-0000-0000-0000000000b1', 'p2', 'principal', 'S-P2', 'active', 'SCH-2'),
 ('U-T2', '00000000-0000-0000-0000-0000000000b2', 't2', 'teacher', 'S-T2', 'active', 'SCH-2');
insert into staff (staff_id, full_name, role, employment_status, hourly_rate, school_id) values
 ('S-P1','P1','principal','active',0,'SCH-1'), ('S-T1','T1','teacher','active',50000,'SCH-1'),
 ('S-T1b','T1b','teacher','active',50000,'SCH-1'), ('S-P2','P2','principal','active',0,'SCH-2'),
 ('S-T2','T2','teacher','active',50000,'SCH-2');
insert into classes (class_id, class_name, assigned_teacher, status, default_tuition_fee, default_meal_fee_per_day, school_id) values
 ('C1','Sunflower','S-T1','active',3500000,30000,'SCH-1'), ('C2','Daisy','S-T1b','active',3500000,30000,'SCH-1'),
 ('C3','Three','S-T2','active',1000000,0,'SCH-2');
insert into students (student_id, full_name, class_id, status, enrollment_date, school_id) values
 ('S1','Kid1','C1','active','2026-09-01','SCH-1'), ('S2','Kid2','C1','paused','2026-09-05','SCH-1'),
 ('S3','Kid3','','active','','SCH-1'), ('S4','Kid4','C2','inactive','2025-09-01','SCH-1'),
 ('S5','Kid5','C404','active','','SCH-1'), ('S6','Kid6','C3','active','2026-10-01','SCH-2');
insert into student_attendance (id, student_id, class_id, date, status, marked_by, school_id) values
 ('SA1','S1','C1','2026-12-01','present','S-T1','SCH-1'), ('SA6','S6','C3','2026-12-01','present','S-T2','SCH-2');
insert into attendance (attendance_id, staff_id, attendance_date, total_working_minutes, approval_status, school_id) values
 ('A-T1','S-T1','2026-12-01',600,'approved','SCH-1');
insert into invoices (id, student_id, class_id, billing_month, tuition_fee, total_amount, school_id) values
 ('I1','S1','C1','2026-12',3500000,4100000,'SCH-1'), ('I6','S6','C3','2026-12',1000000,1000000,'SCH-2');
insert into payroll_summary (payroll_id, staff_id, approved_minutes, hourly_rate, estimated_salary, school_id) values
 ('PY1','S-T1',600,50000,500000,'SCH-1');
insert into school_settings (setting_id, setting_name, setting_value, school_id) values
 ('ST1','school_name','One','SCH-1'), ('ST2','school_name','Two','SCH-2');
SQL
q -f supabase/migrations/20261210000000_school_rls.sql >/dev/null

TABLES="schools users staff attendance attendance_audit_log admin_audit_log students classes student_attendance invoices school_settings payroll_summary"
snapshot() { for t in $TABLES; do sql "select md5(coalesce(string_agg(row_to_json(x)::text, '|' order by row_to_json(x)::text collate \"C\"), '')) from (select * from $t) x"; done; }
policies() { sql "select md5(string_agg(tablename || ':' || policyname || ':' || coalesce(qual, '') || ':' || coalesce(with_check, ''), '|' order by tablename, policyname)) from pg_policies where schemaname = 'public'"; }
BEFORE=$(snapshot)
POLICIES_BEFORE=$(policies)

echo "# Apply"
q -f "$MIGRATION" >/dev/null
echo "ok - migration applied"
expect "existing rules on the old tables are unchanged" "$POLICIES_BEFORE" "$(sql "select md5(string_agg(tablename || ':' || policyname || ':' || coalesce(qual, '') || ':' || coalesce(with_check, ''), '|' order by tablename, policyname)) from pg_policies where schemaname = 'public' and tablename not in ('courses','class_schedules','class_sessions','enrollments','invoice_lines')")"
expect "every new table has row level security on" "5" "$(sql "select count(*) from pg_class where relname in ('courses','class_schedules','class_sessions','enrollments','invoice_lines') and relrowsecurity")"
expect "existing classes become homeroom classes" "homeroom,homeroom,homeroom" "$(sql "select string_agg(kind, ',' order by class_id) from classes")"
expect "existing staff stay paid by the hour" "5" "$(sql "select count(*) from staff where pay_type = 'hourly' and session_rate = 0")"

echo "# One enrollment per student who has a real class"
expect "enrollments made" "ENR-S1:C1:active:2026-09-01,ENR-S2:C1:paused:2026-09-05,ENR-S4:C2:finished:2025-09-01,ENR-S6:C3:active:2026-10-01" \
  "$(sql "select string_agg(enrollment_id || ':' || class_id || ':' || status || ':' || start_date, ',' order by enrollment_id) from enrollments")"
expect "enrollments keep their school" "SCH-2" "$(sql "select school_id from enrollments where student_id = 'S6'")"

echo "# Today's app keeps working (writes only the columns it knows)"
q <<'SQL' >/dev/null
insert into classes (class_id, class_name, assigned_teacher, status, default_tuition_fee) values ('C9','New','S-T1','active',3000000);
update classes set class_name = 'Sunflower A' where class_id = 'C1';
insert into students (student_id, full_name, class_id, status) values ('S9','Kid9','C1','active');
insert into student_attendance (id, student_id, class_id, date, status) values ('SA9','S9','C1','2026-12-02','present');
insert into staff (staff_id, full_name, role, employment_status, hourly_rate) values ('S-N','New','teacher','active',40000);
update staff set hourly_rate = 55000 where staff_id = 'S-T1';
insert into payroll_summary (payroll_id, staff_id, approved_minutes) values ('PY9','S-T1',60);
insert into invoices (id, student_id, class_id, billing_month, total_amount) values ('I9','S9','C1','2026-12',3500000);
SQL
expect "new rows get the new defaults" "homeroom::hourly:0" "$(sql "select (select kind from classes where class_id='C9') || ':' || (select session_id from student_attendance where id='SA9') || ':' || (select pay_type from staff where staff_id='S-N') || ':' || (select sessions_count from payroll_summary where payroll_id='PY9')")"
q -c "delete from invoices where id='I9'; delete from payroll_summary where payroll_id='PY9'; delete from staff where staff_id='S-N'; delete from student_attendance where id='SA9'; delete from students where student_id='S9'; delete from classes where class_id='C9'; update classes set class_name='Sunflower' where class_id='C1'; update staff set hourly_rate=50000 where staff_id='S-T1'" >/dev/null

echo "# Checks on the new tables"
q <<'SQL' >/dev/null
insert into courses (course_id, name, fee_plan, price, total_sessions, session_minutes, school_id) values ('CO1','IELTS 6.5','per_course',8000000,24,90,'SCH-1');
insert into classes (class_id, class_name, kind, course_id, status, school_id) values ('K1','IELTS evening','course','CO1','active','SCH-1');
insert into class_schedules (schedule_id, class_id, weekday, start_time, end_time, teacher_id, school_id) values ('SC1','K1',1,'18:00','19:30','S-T1b','SCH-1');
insert into class_sessions (session_id, class_id, schedule_id, date, start_time, end_time, teacher_id, school_id) values ('SE1','K1','SC1','2026-12-14','18:00','19:30','S-T1b','SCH-1');
insert into class_sessions (session_id, class_id, schedule_id, date, start_time, end_time, teacher_id, school_id) values ('SE2','K1','SC1','2026-12-21','18:00','19:30','S-T1b','SCH-1');
insert into enrollments (enrollment_id, student_id, class_id, school_id) values ('E-S1-K1','S1','K1','SCH-1');
insert into invoice_lines (line_id, invoice_id, enrollment_id, description, unit_price, amount, school_id) values ('L1','I1','E-S1-K1','IELTS 6.5',8000000,8000000,'SCH-1');
SQL
echo "ok - a course, its class, timetable, lessons, enrollment and invoice line can be saved"
expect "one student can be in two classes" "2" "$(sql "select count(*) from enrollments where student_id='S1' and status='active'")"
refused "the same student twice in one class is refused" "insert into enrollments (enrollment_id, student_id, class_id, school_id) values ('E-dup','S1','K1','SCH-1')"
refused "a second lesson from one weekly slot on one date is refused" "insert into class_sessions (session_id, class_id, schedule_id, date, start_time, end_time, school_id) values ('SE-dup','K1','SC1','2026-12-14','18:00','19:30','SCH-1')"
refused "a class of another school is refused" "insert into enrollments (enrollment_id, student_id, class_id, school_id) values ('E-x','S6','K1','SCH-2')"
refused "an invoice of another school is refused" "insert into invoice_lines (line_id, invoice_id, school_id) values ('L-x','I6','SCH-1')"
refused "a lesson that ends before it starts is refused" "insert into class_sessions (session_id, class_id, date, start_time, end_time, school_id) values ('SE-bad','K1','2026-12-15','19:00','18:00','SCH-1')"
refused "a weekday outside 1-7 is refused" "insert into class_schedules (schedule_id, class_id, weekday, start_time, end_time, school_id) values ('SC-bad','K1',8,'18:00','19:00','SCH-1')"
refused "an unknown fee plan is refused" "insert into courses (course_id, fee_plan, school_id) values ('CO-bad','yearly','SCH-1')"
refused "an unknown class kind is refused" "update classes set kind = 'club' where class_id = 'K1'"

echo "# Rules for signed-in people"
declare -A SUB=( [P1]=a1 [T1]=a3 [T1b]=a4 [P2]=b1 [T2]=b2 )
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
denied() { # denied NAME WHO SQL
  local out; out=$(as "$2" "$3" || true)
  if grep -qE "not allowed|row-level security|permission denied|cannot be changed" <<<"$out"; then echo "ok - $1"; else echo "FAIL - $1 (was allowed: $out)"; fails=$((fails+1)); fi
}
rows() { # rows NAME EXPECTED WHO SQL -> how many rows an update or insert changed
  expect "$1" "$2" "$(val "$3" "with r as ($4 returning 1) select count(*) from r")"
}
expect "principal sees their school's courses" "CO1" "$(val P1 "select string_agg(course_id, ',') from courses")"
expect "a teacher sees their school's courses" "CO1" "$(val T1 "select string_agg(course_id, ',') from courses")"
expect "another school sees no courses" "0" "$(val P2 "select count(*) from courses")"
expect "another school sees no enrollments of school 1" "ENR-S6" "$(val P2 "select string_agg(enrollment_id, ',') from enrollments")"
expect "the course teacher sees the lessons they teach" "SE1,SE2" "$(val T1b "select string_agg(session_id, ',' order by 1) from class_sessions")"
expect "the course teacher sees the weekly slot" "SC1" "$(val T1b "select string_agg(schedule_id, ',') from class_schedules")"
expect "the course teacher sees who is in the course class and their homeroom" "E-S1-K1,ENR-S4" "$(val T1b "select string_agg(enrollment_id, ',' order by enrollment_id collate \"C\") from enrollments")"
expect "a homeroom teacher sees only their own class's enrollments" "ENR-S1,ENR-S2" "$(val T1 "select string_agg(enrollment_id, ',' order by 1) from enrollments")"
expect "a teacher who does not teach the course sees none of its lessons" "0" "$(val T1 "select count(*) from class_sessions")"
expect "teachers see no invoice lines" "0" "$(val T1b "select count(*) from invoice_lines")"
expect "principal sees invoice lines" "1" "$(val P1 "select count(*) from invoice_lines")"
denied "anon can read nothing" T1 "reset role; set local role anon; select * from courses"
denied "a teacher cannot add a course" T1 "insert into courses (course_id, school_id) values ('CO-t','SCH-1')"
denied "a teacher cannot enrol a student" T1b "insert into enrollments (enrollment_id, student_id, class_id, school_id) values ('E-t','S2','K1','SCH-1')"
denied "a teacher cannot add a lesson" T1b "insert into class_sessions (session_id, class_id, date, start_time, end_time, teacher_id, school_id) values ('SE-t','K1','2026-12-16','18:00','19:00','S-T1b','SCH-1')"
rows "a teacher cannot change the timetable" "0" T1b "update class_schedules set start_time = '17:00' where schedule_id = 'SC1'"
denied "the teacher cannot move their lesson to another date" T1b "update class_sessions set date = '2026-12-15' where session_id = 'SE1'"
denied "the teacher cannot hand their lesson to someone else" T1b "update class_sessions set teacher_id = 'S-T1' where session_id = 'SE1'"
denied "the teacher cannot cancel their lesson" T1b "update class_sessions set status = 'cancelled' where session_id = 'SE1'"
rows "the teacher can mark their own lesson as held" "1" T1b "update class_sessions set status = 'held', held_at = '2026-12-14T12:30:00Z', note = 'unit 3' where session_id = 'SE1'"
rows "another teacher cannot mark that lesson" "0" T1 "update class_sessions set status = 'held' where session_id = 'SE1'"
rows "the principal can change any lesson" "1" P1 "update class_sessions set status = 'cancelled' where session_id = 'SE2'"
rows "the principal can enrol a student" "1" P1 "insert into enrollments (enrollment_id, student_id, class_id, school_id) values ('E-p','S2','K1','SCH-1')"
denied "a principal cannot enrol into another school" P2 "insert into enrollments (enrollment_id, student_id, class_id, school_id) values ('E-p2','S1','K1','SCH-1')"
denied "nobody can move a course to another school" P1 "update courses set school_id = 'SCH-2' where course_id = 'CO1'"
denied "signed-in people cannot delete" P1 "delete from enrollments where enrollment_id = 'E-S1-K1'"

echo "# Running it twice, undo, and again"
q -f "$MIGRATION" >/dev/null
expect "running the change twice adds no enrollments" "5" "$(sql "select count(*) from enrollments")"
q -c "delete from invoice_lines; delete from enrollments; delete from class_sessions; delete from class_schedules; delete from classes where class_id = 'K1'; delete from courses" >/dev/null
q -f "$UNDO" >/dev/null
expect "undo removes the new tables" "0" "$(sql "select count(*) from pg_class where relname in ('courses','class_schedules','class_sessions','enrollments','invoice_lines')")"
expect "undo removes the new columns" "0" "$(sql "select count(*) from information_schema.columns where table_schema='public' and column_name in ('kind','course_id','room','capacity','teacher_session_rate','session_id','pay_type','session_rate','sessions_count','session_pay')")"
expect "after undo the original data is identical" "$BEFORE" "$(snapshot)"
expect "after undo the original rules are identical" "$POLICIES_BEFORE" "$(policies)"
q -f "$MIGRATION" >/dev/null
expect "the change can be applied again after undo" "4" "$(sql "select count(*) from enrollments")"

dropdb "$DB"
if [ "$fails" -gt 0 ]; then echo "$fails check(s) failed"; exit 1; fi
echo "All checks passed."
