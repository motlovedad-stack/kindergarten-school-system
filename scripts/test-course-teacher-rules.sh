#!/usr/bin/env bash
# Tries the courses step 3 rule change (course teachers read their students and take lesson attendance)
# on a throwaway local Postgres database that imitates Supabase. It never connects to Supabase.
#   PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres bash scripts/test-course-teacher-rules.sh
set -euo pipefail
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
cd "$(dirname "$0")/.."
DB=${TEST_DB:-course_teacher_rules_test}
MIGRATION=supabase/migrations/20261213000000_course_teacher_rules.sql
UNDO=supabase/rollback/20261213000000_course_teacher_rules_down.sql
fails=0
q() { psql -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
sql() { psql -X -qtA -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
expect() { # expect NAME EXPECTED ACTUAL
  if [ "$2" = "$3" ]; then echo "ok - $1"; else echo "FAIL - $1 (expected '$2', got '$3')"; fails=$((fails+1)); fi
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

q -f supabase/migrations/20261212000000_courses.sql >/dev/null

# A course class K1 with no homeroom teacher: T1b teaches its Monday slot. S1 (homeroom C1) is enrolled in it,
# S3 (no homeroom) too, and S2 finished it.
q <<'SQL' >/dev/null
insert into courses (course_id, name, school_id) values ('CO1','English A1','SCH-1');
insert into classes (class_id, class_name, kind, course_id, status, school_id) values ('K1','A1 evening','course','CO1','active','SCH-1');
insert into class_schedules (schedule_id, class_id, weekday, start_time, end_time, teacher_id, school_id) values ('SC1','K1',1,'18:00','19:30','S-T1b','SCH-1');
insert into class_sessions (session_id, class_id, schedule_id, date, start_time, end_time, teacher_id, school_id) values ('SE1','K1','SC1','2026-12-14','18:00','19:30','S-T1b','SCH-1');
insert into enrollments (enrollment_id, student_id, class_id, status, school_id) values
 ('E1','S1','K1','active','SCH-1'), ('E3','S3','K1','active','SCH-1'), ('E2','S2','K1','finished','SCH-1');
SQL
TODAY=$(TZ=Asia/Ho_Chi_Minh date +%F)
q -c "insert into class_sessions (session_id, class_id, schedule_id, date, start_time, end_time, teacher_id, school_id) values ('SE0','K1','','$TODAY','18:00','19:30','S-T1b','SCH-1')" >/dev/null
guard() { sql "select md5(prosrc) from pg_proc where proname = 'guard_student_attendance'"; }
GUARD_BEFORE=$(guard)
policies() { sql "select md5(string_agg(tablename || ':' || policyname || ':' || coalesce(qual, '') || ':' || coalesce(with_check, ''), '|' order by tablename, policyname)) from pg_policies where schemaname = 'public'"; }
POLICIES_BEFORE=$(policies)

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

echo "# Before"
expect "a course teacher cannot read the course's students yet" "S4" "$(val T1b "select string_agg(student_id, ',' order by 1) from students")"

echo "# Apply"
q -f "$MIGRATION" >/dev/null
echo "ok - migration applied"
expect "only the students and student attendance rules change" "student_attendance_insert,student_attendance_read,student_attendance_update,students_read" \
  "$(sql "select string_agg(policyname, ',' order by tablename, policyname) from pg_policies where schemaname = 'public' and tablename in ('students','student_attendance') and (qual like '%teaches_enrolled_student%' or qual like '%teaches_class_any%' or with_check like '%teaches_class_any%')")"

echo "# Teachers"
expect "the course teacher reads the students enrolled in their class (and their own homeroom)" "S1,S3,S4" "$(val T1b "select string_agg(student_id, ',' order by 1) from students")"
expect "a finished enrollment does not open the student to the teacher" "0" "$(val T1b "select count(*) from students where student_id = 'S2'")"
expect "the homeroom teacher still reads exactly their class" "S1,S2" "$(val T1 "select string_agg(student_id, ',' order by 1) from students")"
expect "a teacher of another school reads none of these" "S6" "$(val T2 "select string_agg(student_id, ',' order by 1) from students")"
rows "the course teacher can take attendance for today's lesson" "1" T1b "insert into student_attendance (id, student_id, class_id, date, status, marked_by, session_id, school_id) values ('SL1','S1','K1','$TODAY','present','S-T1b','SE0','SCH-1')"
denied "not for a lesson that has not happened" T1b "insert into student_attendance (id, student_id, class_id, date, status, marked_by, session_id, school_id) values ('SL5','S1','K1','2026-12-31','present','S-T1b','SE1','SCH-1')"
denied "not with a date other than the lesson's" T1b "insert into student_attendance (id, student_id, class_id, date, status, marked_by, session_id, school_id) values ('SL6','S1','K1','$TODAY','present','S-T1b','SE1','SCH-1')"
denied "not for a student who finished the course" T1b "insert into student_attendance (id, student_id, class_id, date, status, marked_by, session_id, school_id) values ('SL7','S2','K1','$TODAY','present','S-T1b','SE0','SCH-1')"
denied "not signed as someone else" T1b "insert into student_attendance (id, student_id, class_id, date, status, marked_by, session_id, school_id) values ('SL8','S3','K1','$TODAY','present','S-T1','SE0','SCH-1')"
q -c "insert into student_attendance (id, student_id, class_id, date, status, marked_by, session_id, school_id) values ('SL9','S3','K1','$TODAY','present','S-T1b','SE0','SCH-1')" >/dev/null
rows "the course teacher can change a lesson mark" "1" T1b "update student_attendance set status = 'excused_absent', marked_by = 'S-T1b' where id = 'SL9'"
denied "but not move it to another lesson" T1b "update student_attendance set session_id = 'SE1', marked_by = 'S-T1b' where id = 'SL9'"
denied "another teacher is refused a lesson mark in the course class" T1 "insert into student_attendance (id, student_id, class_id, date, status, session_id, school_id) values ('SL3','S1','K1','2026-12-14','present','SE1','SCH-1')"
rows "the homeroom teacher still takes daily attendance" "1" T1 "insert into student_attendance (id, student_id, class_id, date, status, marked_by, school_id) values ('SD1','S1','C1','$TODAY','present','S-T1','SCH-1')"
denied "a daily mark still needs the student's own class" T1b "insert into student_attendance (id, student_id, class_id, date, status, marked_by, school_id) values ('SD2','S1','K1','$TODAY','present','S-T1b','SCH-1')"
denied "a teacher of another school is refused" T2 "insert into student_attendance (id, student_id, class_id, date, status, session_id, school_id) values ('SL4','S1','K1','2026-12-14','present','SE1','SCH-1')"
expect "the principal still reads every student of the school" "5" "$(val P1 "select count(*) from students")"

echo "# Twice, undo"
q -f "$MIGRATION" >/dev/null
echo "ok - running it twice is harmless"
q -f "$UNDO" >/dev/null
expect "after undo the rules are exactly as before" "$POLICIES_BEFORE" "$(policies)"
expect "after undo the attendance guard is exactly as before" "$GUARD_BEFORE" "$(guard)"
expect "after undo the helper is gone" "0" "$(sql "select count(*) from pg_proc where proname = 'teaches_enrolled_student'")"
expect "after undo the course teacher is back to their homeroom only" "S4" "$(val T1b "select string_agg(student_id, ',' order by 1) from students")"

dropdb "$DB"
if [ "$fails" -gt 0 ]; then echo "$fails check(s) failed"; exit 1; fi
echo "All checks passed."
