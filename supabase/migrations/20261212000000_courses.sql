-- Courses and timetable, step 1: the database tables only.
--
-- Everything here only ADDS things, so the app that is live today keeps working unchanged:
--   * new tables: courses, class_schedules (weekly slots), class_sessions (one row per lesson held or
--     planned), enrollments (a student in a class, so one student can be in many classes) and
--     invoice_lines (the lines of an invoice, for course and per-session fees)
--   * new columns with defaults on classes, student_attendance, staff and payroll_summary
--   * one enrollment for every student who already has a class, so the current school's data is
--     ready for the next step without anyone typing it in again
--   * row level security rules for the new tables, written the same way as 20261210000000_school_rls.sql
--
-- The app does not read or write any of this yet. It reads rows with select *, and writes only the
-- columns it knows, so the new columns and tables are invisible to it until the next step wires them in.
-- Existing rules (policies) and checks on the old tables are not changed here.
--
-- Undo: supabase/rollback/20261212000000_courses_down.sql
-- Test: scripts/test-courses-migration.sh (local Postgres)

begin;

-- ---------------------------------------------------------------------------
-- New columns on existing tables. All have defaults, so rows written by today's app stay valid.
-- ---------------------------------------------------------------------------

-- classes: a homeroom class (kindergarten) or a course class (a group taking a course on a timetable).
alter table public.classes add column if not exists kind text not null default 'homeroom';
alter table public.classes add column if not exists course_id text not null default '';
alter table public.classes add column if not exists start_date text not null default '';
alter table public.classes add column if not exists end_date text not null default '';
alter table public.classes add column if not exists room text not null default '';
alter table public.classes add column if not exists capacity double precision;
alter table public.classes add column if not exists teacher_session_rate double precision;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'classes_kind_check' and conrelid = 'public.classes'::regclass) then
    alter table public.classes add constraint classes_kind_check check (kind in ('homeroom', 'course'));
  end if;
end $$;

-- student_attendance: which lesson the mark is for ('' = a whole day, as today).
alter table public.student_attendance add column if not exists session_id text not null default '';

-- staff: paid by the hour (as today), per lesson taught, or both.
alter table public.staff add column if not exists pay_type text not null default 'hourly';
alter table public.staff add column if not exists session_rate double precision not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_pay_type_check' and conrelid = 'public.staff'::regclass) then
    alter table public.staff add constraint staff_pay_type_check check (pay_type in ('hourly', 'per_session', 'both'));
  end if;
end $$;

-- payroll_summary: lessons taught in the period and the pay for them (0 for hourly staff).
alter table public.payroll_summary add column if not exists sessions_count double precision not null default 0;
alter table public.payroll_summary add column if not exists session_pay double precision not null default 0;

-- Same-school links: the new tables point at a class, student or invoice of their own school only.
create unique index if not exists classes_school_class_key on public.classes (school_id, class_id);
create unique index if not exists students_school_student_key on public.students (school_id, student_id);
create unique index if not exists invoices_school_invoice_key on public.invoices (school_id, id);

-- ---------------------------------------------------------------------------
-- New tables. Text ids and dates, like the rest of the app (it began on Google Sheets).
-- ---------------------------------------------------------------------------

-- What the centre sells: "IELTS 6.5", "Kids English level 2". A class is one group taking a course.
create table if not exists public.courses (
  course_id text primary key,
  school_id text not null references public.schools (school_id) on update cascade on delete restrict,
  name text not null default '',
  subject text not null default '',
  level text not null default '',
  total_sessions double precision not null default 0,
  session_minutes double precision not null default 0,
  -- monthly: a fee each month; per_course: one fee for the whole course;
  -- package: a fee for package_sessions lessons; per_session: a fee for each lesson attended.
  fee_plan text not null default 'monthly' check (fee_plan in ('monthly', 'per_course', 'package', 'per_session')),
  price double precision not null default 0,
  package_sessions double precision not null default 0,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at text not null default '',
  updated_at text not null default ''
);

-- The weekly timetable of a class: "Mondays 18:00-19:30 in room 2 with teacher X".
create table if not exists public.class_schedules (
  schedule_id text primary key,
  school_id text not null references public.schools (school_id) on update cascade on delete restrict,
  class_id text not null,
  weekday smallint not null check (weekday between 1 and 7), -- 1 = Monday ... 7 = Sunday
  start_time text not null check (start_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  end_time text not null check (end_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  room text not null default '',
  teacher_id text not null default '',
  valid_from text not null default '',
  valid_to text not null default '',
  created_at text not null default '',
  updated_at text not null default '',
  check (end_time > start_time),
  foreign key (school_id, class_id) references public.classes (school_id, class_id) on update cascade on delete restrict
);
create index if not exists class_schedules_school_class_idx on public.class_schedules (school_id, class_id);
create index if not exists class_schedules_school_teacher_idx on public.class_schedules (school_id, teacher_id);

-- One lesson on one date, made from a weekly slot (schedule_id) or added by hand (schedule_id '').
create table if not exists public.class_sessions (
  session_id text primary key,
  school_id text not null references public.schools (school_id) on update cascade on delete restrict,
  class_id text not null,
  schedule_id text not null default '',
  date text not null check (date ~ '^\d{4}-\d{2}-\d{2}$'),
  start_time text not null check (start_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  end_time text not null check (end_time ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  room text not null default '',
  teacher_id text not null default '',
  status text not null default 'scheduled' check (status in ('scheduled', 'held', 'cancelled', 'makeup')),
  note text not null default '',
  held_at text not null default '',
  created_at text not null default '',
  updated_at text not null default '',
  check (end_time > start_time),
  foreign key (school_id, class_id) references public.classes (school_id, class_id) on update cascade on delete restrict
);
-- A weekly slot makes at most one lesson per date, so making the timetable twice is harmless.
create unique index if not exists class_sessions_slot_date_key
  on public.class_sessions (school_id, schedule_id, date) where schedule_id <> '';
create index if not exists class_sessions_school_class_idx on public.class_sessions (school_id, class_id, date);
create index if not exists class_sessions_school_teacher_idx on public.class_sessions (school_id, teacher_id, date);

-- A student in a class. students.class_id stays as the homeroom class for the kindergarten screens.
create table if not exists public.enrollments (
  enrollment_id text primary key,
  school_id text not null references public.schools (school_id) on update cascade on delete restrict,
  student_id text not null,
  class_id text not null,
  start_date text not null default '',
  end_date text not null default '',
  status text not null default 'active' check (status in ('active', 'paused', 'finished', 'dropped')),
  price_override double precision,
  created_at text not null default '',
  updated_at text not null default '',
  foreign key (school_id, student_id) references public.students (school_id, student_id) on update cascade on delete restrict,
  foreign key (school_id, class_id) references public.classes (school_id, class_id) on update cascade on delete restrict
);
create index if not exists enrollments_school_student_idx on public.enrollments (school_id, student_id);
create index if not exists enrollments_school_class_idx on public.enrollments (school_id, class_id);
-- A student is in a class at most once at a time.
create unique index if not exists enrollments_one_active_key
  on public.enrollments (school_id, student_id, class_id) where status in ('active', 'paused');

-- The lines of an invoice. Today's invoices keep their own totals; lines are for course fees.
create table if not exists public.invoice_lines (
  line_id text primary key,
  school_id text not null references public.schools (school_id) on update cascade on delete restrict,
  invoice_id text not null,
  enrollment_id text not null default '',
  description text not null default '',
  quantity double precision not null default 1,
  unit_price double precision not null default 0,
  amount double precision not null default 0,
  sessions double precision not null default 0,
  created_at text not null default '',
  foreign key (school_id, invoice_id) references public.invoices (school_id, id) on update cascade on delete restrict
);
create index if not exists invoice_lines_school_invoice_idx on public.invoice_lines (school_id, invoice_id);

do $$
declare t text;
begin
  foreach t in array array['courses', 'class_schedules', 'class_sessions', 'enrollments', 'invoice_lines'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Every student who has a class gets one enrollment in it, so nothing needs typing in again.
-- ---------------------------------------------------------------------------
insert into public.enrollments (enrollment_id, school_id, student_id, class_id, start_date, status, created_at, updated_at)
select 'ENR-' || s.student_id, s.school_id, s.student_id, s.class_id, s.enrollment_date,
       case s.status when 'active' then 'active' when 'paused' then 'paused' else 'finished' end,
       to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
       to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
from public.students s
join public.classes c on c.school_id = s.school_id and c.class_id = s.class_id
where s.class_id <> ''
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Rules (policies) for the new tables. Same approach as 20261210000000_school_rls.sql.
-- ---------------------------------------------------------------------------

-- Does the signed-in teacher teach this class: its homeroom teacher, or the teacher of one of its
-- weekly slots or lessons (a stand-in teacher included)?
create or replace function app_private.teaches_class_any(p_school text, p_class text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_class <> '' and (
    app_private.teaches_class(p_school, p_class)
    or exists (select 1 from public.class_schedules cs
               where cs.school_id = p_school and cs.class_id = p_class and cs.teacher_id <> ''
                 and cs.teacher_id = app_private.my_staff_id(p_school))
    or exists (select 1 from public.class_sessions se
               where se.school_id = p_school and se.class_id = p_class and se.teacher_id <> ''
                 and se.teacher_id = app_private.my_staff_id(p_school))
  )
$$;
revoke all on function app_private.teaches_class_any(text, text) from public;
grant execute on function app_private.teaches_class_any(text, text) to authenticated;

revoke all on public.courses, public.class_schedules, public.class_sessions, public.enrollments,
  public.invoice_lines from anon;
grant select, insert, update on public.courses, public.class_schedules, public.class_sessions,
  public.enrollments, public.invoice_lines to authenticated;
revoke delete, truncate on public.courses, public.class_schedules, public.class_sessions,
  public.enrollments, public.invoice_lines from authenticated;

-- courses: everyone at the school reads them; admins change them.
drop policy if exists courses_read on public.courses;
create policy courses_read on public.courses for select to authenticated
  using (app_private.is_member(school_id));
drop policy if exists courses_insert on public.courses;
create policy courses_insert on public.courses for insert to authenticated
  with check (app_private.is_admin(school_id));
drop policy if exists courses_update on public.courses;
create policy courses_update on public.courses for update to authenticated
  using (app_private.is_admin(school_id)) with check (app_private.is_admin(school_id));

-- weekly slots: admins all; a teacher sees their own slots and the slots of classes they teach.
drop policy if exists class_schedules_read on public.class_schedules;
create policy class_schedules_read on public.class_schedules for select to authenticated
  using (app_private.is_admin(school_id)
         or (teacher_id <> '' and teacher_id = app_private.my_staff_id(school_id))
         or app_private.teaches_class_any(school_id, class_id));
drop policy if exists class_schedules_insert on public.class_schedules;
create policy class_schedules_insert on public.class_schedules for insert to authenticated
  with check (app_private.is_admin(school_id));
drop policy if exists class_schedules_update on public.class_schedules;
create policy class_schedules_update on public.class_schedules for update to authenticated
  using (app_private.is_admin(school_id)) with check (app_private.is_admin(school_id));

-- lessons: admins all; a teacher sees their own lessons and those of classes they teach, and may mark
-- their own lessons as held (the check below limits what they can change).
drop policy if exists class_sessions_read on public.class_sessions;
create policy class_sessions_read on public.class_sessions for select to authenticated
  using (app_private.is_admin(school_id)
         or (teacher_id <> '' and teacher_id = app_private.my_staff_id(school_id))
         or app_private.teaches_class_any(school_id, class_id));
drop policy if exists class_sessions_insert on public.class_sessions;
create policy class_sessions_insert on public.class_sessions for insert to authenticated
  with check (app_private.is_admin(school_id));
drop policy if exists class_sessions_update on public.class_sessions;
create policy class_sessions_update on public.class_sessions for update to authenticated
  using (app_private.is_admin(school_id) or (teacher_id <> '' and teacher_id = app_private.my_staff_id(school_id)))
  with check (app_private.is_admin(school_id) or (teacher_id <> '' and teacher_id = app_private.my_staff_id(school_id)));

-- enrollments: admins all; a teacher sees who is in the classes they teach.
drop policy if exists enrollments_read on public.enrollments;
create policy enrollments_read on public.enrollments for select to authenticated
  using (app_private.is_admin(school_id) or app_private.teaches_class_any(school_id, class_id));
drop policy if exists enrollments_insert on public.enrollments;
create policy enrollments_insert on public.enrollments for insert to authenticated
  with check (app_private.is_admin(school_id));
drop policy if exists enrollments_update on public.enrollments;
create policy enrollments_update on public.enrollments for update to authenticated
  using (app_private.is_admin(school_id)) with check (app_private.is_admin(school_id));

-- invoice lines: admins only, like invoices.
drop policy if exists invoice_lines_admin on public.invoice_lines;
create policy invoice_lines_admin on public.invoice_lines for all to authenticated
  using (app_private.is_admin(school_id)) with check (app_private.is_admin(school_id));

-- No row may move to another school.
do $$
declare t text;
begin
  foreach t in array array['courses', 'class_schedules', 'class_sessions', 'enrollments', 'invoice_lines'] loop
    execute format('drop trigger if exists keep_school on public.%I', t);
    execute format('create trigger keep_school before update on public.%I for each row execute function app_private.keep_school()', t);
  end loop;
end
$$;

-- lessons: a teacher who is not an admin may only mark their own lesson as held, with a note.
-- The date, time, class, room and teacher stay as the admin set them.
create or replace function app_private.guard_class_sessions() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' or app_private.is_admin(new.school_id) then return new; end if;
  if (new.session_id, new.class_id, new.schedule_id, new.date, new.start_time, new.end_time, new.room,
      new.teacher_id, new.created_at)
     is distinct from
     (old.session_id, old.class_id, old.schedule_id, old.date, old.start_time, old.end_time, old.room,
      old.teacher_id, old.created_at)
     or (new.status is distinct from old.status
         and not (old.status in ('scheduled', 'makeup') and new.status = 'held')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return new;
end
$$;
revoke all on function app_private.guard_class_sessions() from public;
grant execute on function app_private.guard_class_sessions() to authenticated;
drop trigger if exists guard_class_sessions on public.class_sessions;
create trigger guard_class_sessions before update on public.class_sessions
  for each row execute function app_private.guard_class_sessions();

commit;
