# Courses and timetable

This turns the app from "one class per child, one monthly fee" (a kindergarten) into something a
tutoring or language centre can also use: courses, class groups that meet on a weekly timetable,
students in several classes at once, attendance per lesson, fees per course, package or lesson, and
teacher pay per lesson. The current kindergarten keeps working exactly as it does today.

It is done in small steps. Each one is safe on its own and the app keeps working between them.

| Step | What changes | Live database |
| --- | --- | --- |
| 1. Tables only (done, applied to the live database) | New tables, new columns with defaults, rules, one enrollment per current student. The app does not use them yet. | Apply the migration, with the owner's go-ahead |
| 2. The app reads and writes them (done) | New columns move into `TABLES`, repositories and services for courses, timetable, lessons and enrollments. Hidden behind a per-school switch, off by default. | Nothing new (step 1 must be applied first) |
| 3. Screens (done) | Courses, timetable, taking attendance per lesson, enrolling a student in a class. Shown only when the school's switch is on. | One small rule change so course teachers can see their students and mark lessons, with the owner's go-ahead |
| 4. Fees and pay (this change) | Invoice lines for monthly, per-lesson, per-course and package fees; free make-up lessons; per-lesson teacher pay. Only when the school's switch is on. | Nothing new |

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

The app-side list of these tables is `src/lib/repositories/course-schema.ts`; step 2 adds it to `TABLES`.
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

Step 2 reads and writes the new columns, so first go back to a version of the app from before step 2.
Then run `supabase/rollback/20261212000000_courses_down.sql`. It drops the new tables (and anything typed
into them), columns, indexes and rules. Existing data is not changed.

## Step 2: the app reads and writes them

Nothing changes on screen and nothing changes in the database. What changes in the code:

- `TABLES` now lists the new tables and columns, so every backend (Supabase, Google Sheets, memory) reads
  and writes them. A string column can have a default (`classes.kind` = `homeroom`, `staff.pay_type` =
  `hourly`), used when a row is read without it (older Google Sheets rows) and when it is written without it,
  so rows saved by the kindergarten code always pass the database checks.
- New domain types in `src/lib/domain/courses.ts`. The new fields on classes, staff, attendance and payroll
  are optional in the types: missing means "as before" (a kindergarten class, an hourly teacher, a whole-day
  attendance mark, no lesson pay).
- `courses_enabled` in the school settings, off by default. `settingsService.setCoursesEnabled` switches it
  (principals and admins). Saving the settings form keeps whatever it is.
- `src/lib/services/course-service.ts`, used only when the switch is on (otherwise every call refuses):
  - courses, and class groups of a course (`kind = course`);
  - weekly slots, refused when the teacher or the room already has another class at that time;
    ending a slot cancels its later lessons (nothing is deleted);
  - making the lessons of a class from its slots for a date range, at most 190 days at a time. Running it
    again adds nothing twice, and it stays inside the class's start and end dates. A lesson names the slot's
    teacher, or the class teacher when the slot has none, because the database lets a teacher mark only
    lessons that name them;
  - make-up lessons added by hand, cancelling, and marking a lesson held (its teacher or an admin, once);
  - the timetable for a date range: admins see everything, a teacher sees the classes they teach;
  - enrolling a student in a course class (once at a time, up to the class size), pausing, finishing,
    dropping and bringing back; the roster of a class.
- Permissions: `courses:manage` (principals and admins) and `lessons:teach` (everyone).
- Kindergarten screens only see kindergarten classes: the class list, a student's class and daily
  attendance leave course classes out. A kindergarten class's students stay in `students.class_id`; the
  enrollments made for them in step 1 are not used by the app yet. Fees and pay are unchanged (step 4).

Google Sheets deployments must run `npm run sheets:init` once after deploying this, to add the new columns
and tabs. The live site uses Supabase, which has them since step 1.

## Step 3: the screens

All of this shows only when the school's courses switch is on. With it off (today) nothing changes on screen.

- **Settings:** a "Courses" card with a button to switch courses on or off, with an optional reason.
  Principals and admins only; the change is written to the audit log.
- **Menu:** "Courses" (principals and admins) and "Timetable" (everyone) appear after "Classes" when the
  switch is on.
- **Courses page** (`/admin/courses`): course classes with their course, teacher and room, a form to add a
  class group, and the list of courses with their fee plan and price, each editable, plus a form to add one.
- **Course class page** (`/admin/courses/<class id>`): weekly slots (add, change, end), making the lessons
  for a date range, the lessons from a week ago to four weeks ahead with a cancel button, a make-up lesson
  form, the students with pause, finish and drop, an enroll form and the class details.
- **Timetable** (`/admin/timetable?week=YYYY-MM-DD`): one week of lessons by day. A teacher sees the classes
  they teach.
- **Lesson page** (`/admin/timetable/<lesson id>`): the lesson's state, "Mark as held" for its teacher or an
  admin, cancel for an admin, and the attendance sheet for the lesson. It reuses the daily attendance sheet.

### Attendance per lesson

`courseService.lessonSheet` and `saveLessonAttendance`. One row per student per lesson in
`student_attendance`, with `session_id` set, the lesson's class and the lesson's date. The sheet lists the
students enrolled (active, started by the lesson's date) plus anyone already marked; unsaved students
show as present. Saving is refused for a cancelled lesson, a lesson that has not happened yet, a student
not in the class, and, for a teacher, a lesson more than 7 days ago (admins can still fix it).

Lesson marks never count as a whole-day mark: the daily sheet, meals and billing skip rows with a
`session_id` (`latestPerStudentDate` in `src/lib/domain/billing.ts`), so a kindergarten child who also
has an evening lesson keeps their own day mark. Tests: `tests/course-screens.test.ts`.

### The rule change for teachers

The live site reads data as the signed-in person, so the database rules apply. Today a teacher can only
read students of their homeroom class and mark whole days for it. A course teacher who is not that child's
homeroom teacher could not open the lesson sheet or save it. Admins are not affected.

`supabase/migrations/20261213000000_course_teacher_rules.sql`:

- `app_private.teaches_enrolled_student`: true when the person teaches a class (homeroom, slot or lesson)
  that the student is enrolled in (active or paused).
- Teachers may read those students, and read and write attendance for any class they teach.
- The attendance guard keeps the old checks for whole-day marks. A lesson mark must name a lesson of that
  class on that date that is not cancelled, for a student enrolled in the class; a change may not move a
  mark to another student, date or lesson.

Test locally (never touches Supabase):

```bash
PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres bash scripts/test-course-teacher-rules.sh
```

It checks the rules before and after, what a course teacher can and cannot do, that running it twice is
harmless, and that the undo puts back the original rules exactly.

Apply to the live database only with the owner's go-ahead, after a backup as in step 1, and after this step
is deployed. Until then the screens work for principals and admins, and the switch can stay off.

### Undo

Switch courses off in Settings: the screens and menu links go away and nothing else changes. To remove the
rule change, run `supabase/rollback/20261213000000_course_teacher_rules_down.sql`. If step 1 is ever undone
as well, run this one first, then `20261212000000_courses_down.sql`.

## Step 4: fees and pay

Everything here runs only when the school's courses switch is on. With it off, invoices, parent messages and
payroll are exactly as before, even if course data is in the database. No migration: the tables from step 1
already have `invoice_lines`, the course price fields and the staff pay fields. One new setting,
`unexcused_uses_session`, is a row in `school_settings` (missing = on).

### Fees

Each student still gets one invoice a month. A kindergarten student's invoice keeps its tuition and meals; a
student who only takes courses gets an invoice with no kindergarten class (`class_id` empty, those amounts 0).
Each course fee is a line on that invoice (`src/lib/domain/course-fees.ts`):

| Course fee plan | When it is billed | Line |
| --- | --- | --- |
| Monthly | By "Create this month's invoices", for every active enrollment that started by the month's end. A full month, no proration. | 1 × the price |
| Per lesson | By the monthly run, for the lessons the student used **last month** (like the meal deduction). | lessons used × the price |
| Per course | From the student's row on the class page ("Charge course fee"), once. | 1 × the price |
| Package | From the student's row on the class page ("Sell another package"), as often as needed. | the price, with its number of lessons |

- An enrollment's own price (`price_override`) wins over the course price. It can be set when enrolling.
- A lesson is used when the student was present. An unexcused absence also uses one unless the school
  turns that off in Settings. Excused absences and cancelled lessons never do.
- Package balance = lessons on the student's live lines (package sales plus free make-up lessons) minus
  lessons used since the enrollment started. "Give a free make-up lesson" adds a line of 0 with one lesson.
  Students with 2 lessons left or fewer are listed on the Billing page.
- Running the monthly run again adds only missing lines (one per enrollment) to unpaid invoices. A paid
  invoice is never changed by it; the run reports how many it skipped. A fee from the class page refuses a
  paid invoice (mark it unpaid first), but a free lesson may go on one because it costs nothing.
- Course lines are not edited on the invoice. Editing an invoice keeps them in the total; a negative other
  fee can take money off.
- Lines on a voided invoice no longer count, for the balance or for "already billed".
- Parent messages list each line. A course-only invoice leaves out the tuition, meal and deduction rows.

### Teacher pay

- Each person has a pay type: by the hour (the default, as before), per lesson, or both, and a pay per lesson.
- A course class can set its own pay per lesson, which wins over the teacher's.
- Payroll counts lessons marked **held** in the period, for whoever taught them: the lesson's teacher, or the
  class teacher when the lesson names none. A substitute is paid, the usual teacher is not. Cancelled or
  unmarked lessons are not paid.
- Pay = hours pay (unless per lesson only) + lessons × rate (unless by the hour only). Saved payroll rows
  also keep the number of lessons and the lesson pay.

### Known limit

Two servers adding lines to the same invoice at the same moment could add a line twice (the lock is per
server). The monthly run's own duplicate check covers new invoices only.
