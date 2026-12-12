# Courses and timetable

This turns the app from "one class per child, one monthly fee" (a kindergarten) into something a
tutoring or language centre can also use: courses, class groups that meet on a weekly timetable,
students in several classes at once, attendance per lesson, fees per course, package or lesson, and
teacher pay per lesson. The current kindergarten keeps working exactly as it does today.

It is done in small steps. Each one is safe on its own and the app keeps working between them.

| Step | What changes | Live database |
| --- | --- | --- |
| 1. Tables only (this change) | New tables, new columns with defaults, rules, one enrollment per current student. The app does not use them yet. | Apply the migration, with the owner's go-ahead |
| 2. The app reads and writes them | New columns move into `TABLES`, repositories and services for courses, timetable, lessons and enrollments. Hidden behind a per-school switch, off by default. | Nothing new (step 1 must be applied first) |
| 3. Screens | Courses, timetable, taking attendance per lesson, enrolling a student in a class. | Nothing new |
| 4. Fees and pay | Invoice lines for course, package and per-lesson fees; per-lesson teacher pay. | Nothing new |

## Step 1: the tables

`supabase/migrations/20261212000000_courses.sql` only adds things:

- `courses`: what the centre sells, with its fee plan (`monthly`, `per_course`, `package`, `per_session`).
- `class_schedules`: the weekly timetable of a class (weekday 1 = Monday, start and end time, room, teacher).
- `class_sessions`: one row per lesson on a date, made from a weekly slot or added by hand
  (`scheduled`, `held`, `cancelled`, `makeup`). One weekly slot makes at most one lesson per date.
- `enrollments`: a student in a class, so one student can be in many classes. Every student who has a
  class today gets one enrollment (`ENR-<student id>`), with the status taken from the student
  (active stays active, paused stays paused, anything else becomes finished).
- `invoice_lines`: lines of an invoice for course fees. Today's invoices keep their own totals.
- New columns, all with defaults: `classes.kind` (`homeroom` for every existing class, or `course`),
  `course_id`, `start_date`, `end_date`, `room`, `capacity`, `teacher_session_rate`;
  `student_attendance.session_id` (`''` = a whole day, as today); `staff.pay_type` (`hourly` for
  everyone today, or `per_session`, `both`) and `session_rate`; `payroll_summary.sessions_count` and `session_pay`.

Rules for signed-in logins (same approach as Phase 3 in `MULTI_SCHOOL.md`): everyone at a school reads its
courses; admins change everything; a teacher sees the timetable, lessons and enrollments of the classes
they teach (homeroom teacher, or teacher of a slot or lesson) and may only mark their own lesson as held,
with a note. Invoice lines are admin-only. Nothing can be deleted or moved to another school by a
signed-in login. The rules on the existing tables are not changed in this step.

The app-side list of these tables is `src/lib/repositories/course-schema.ts`. It stays out of `TABLES`
until the live database has the new columns, because the Supabase driver writes every column in `TABLES`.
`tests/course-schema.test.ts` checks that the list and the migration match.

### Test locally (never touches Supabase)

```bash
PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres bash scripts/test-courses-migration.sh
```

It builds a throwaway database from the earlier migrations with fake data for two schools, applies the
change and checks: the enrollments made from today's students, that rows written the old way still work,
the checks on the new tables, the rules for principals and teachers of both schools, that running it twice
is harmless, and that the undo leaves the original data and rules exactly as they were.

### Applying to the live database (only with the owner's go-ahead)

1. Back up every app table into a private schema, as for Phase 1, and compare row counts.
2. Apply `supabase/migrations/20261212000000_courses.sql`.
3. Check: `select count(*) from enrollments` equals the number of students whose class exists, and
   `select kind, count(*) from classes group by kind` shows only `homeroom`.
4. Smoke test the live site: log in, clock in/out, take student attendance, open billing and payroll.

This must happen before step 2 is deployed.

### Undo

Run `supabase/rollback/20261212000000_courses_down.sql` before step 2 is deployed. It drops the new tables
(and anything typed into them), columns, indexes and rules. Existing data is not changed.
