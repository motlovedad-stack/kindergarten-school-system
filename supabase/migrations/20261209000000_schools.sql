-- Multi-school, Phase 1: teach the database about schools.
--
-- Everything here only ADDS things, so the app that is live today keeps working unchanged:
--   * new table public.schools, with the current school inserted as School #1 (school_id 'SCH-1')
--   * a school_id column on all 11 app tables, filled with 'SCH-1' for every existing row
--   * school_id defaults to 'SCH-1' so rows written by today's app (which does not know about
--     schools yet) still land in School #1. Phase 2 makes the app set school_id itself and then
--     drops these defaults.
--   * per-school uniqueness for usernames, logins and setting names, and school_id indexes
--
-- public.users already holds one row per person per school (auth login + role + staff record),
-- so it acts as the school membership table: a person who works at two schools gets two rows
-- with the same auth_user_id and different school_id.
--
-- Undo: supabase/rollback/20261209000000_schools_down.sql
-- Check: supabase/checks/schools_backfill_check.sql (must report 0 for every table)

begin;

create table if not exists public.schools (
  school_id text primary key,
  name text not null,
  code text not null,
  status text not null default 'active' check (status in ('active', 'paused', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists schools_code_key on public.schools (lower(code));
alter table public.schools enable row level security;

-- School #1 is the school using the app today. Its name comes from the saved school_name
-- setting when there is one, otherwise the app's default name. It can be renamed later.
insert into public.schools (school_id, name, code)
values (
  'SCH-1',
  coalesce(
    (select nullif(setting_value, '') from public.school_settings where setting_name = 'school_name' limit 1),
    'English Kindergarten'
  ),
  'school-1'
)
on conflict (school_id) do nothing;

-- Add school_id to every app table, backfill School #1, and index it.
do $$
declare
  t text;
begin
  foreach t in array array[
    'users', 'staff', 'attendance', 'attendance_audit_log', 'admin_audit_log', 'students',
    'classes', 'student_attendance', 'invoices', 'school_settings', 'payroll_summary'
  ] loop
    execute format('alter table public.%I add column if not exists school_id text', t);
    execute format('update public.%I set school_id = %L where school_id is null', t, 'SCH-1');
    execute format('alter table public.%I alter column school_id set default %L', t, 'SCH-1');
    execute format('alter table public.%I alter column school_id set not null', t);
    if not exists (
      select 1 from pg_constraint where conname = t || '_school_id_fkey' and conrelid = format('public.%I', t)::regclass
    ) then
      execute format(
        'alter table public.%I add constraint %I foreign key (school_id) references public.schools (school_id) on update cascade on delete restrict',
        t, t || '_school_id_fkey'
      );
    end if;
    execute format('create index if not exists %I on public.%I (school_id)', t || '_school_idx', t);
  end loop;
end
$$;

-- Usernames only need to be unique inside a school (empty usernames are allowed and ignored).
create unique index if not exists users_school_username_key
  on public.users (school_id, lower(username)) where username <> '';
-- One login can belong to many schools, but only once per school.
create unique index if not exists users_school_auth_key
  on public.users (school_id, auth_user_id) where auth_user_id <> '';
-- Each school has its own copy of every setting.
create unique index if not exists school_settings_school_name_key
  on public.school_settings (school_id, setting_name);

-- Composite indexes for the lookups the app makes most, now scoped by school.
create index if not exists attendance_school_staff_idx on public.attendance (school_id, staff_id, attendance_date);
create index if not exists attendance_school_date_idx on public.attendance (school_id, attendance_date);
create index if not exists student_attendance_school_date_idx on public.student_attendance (school_id, date, class_id);
create index if not exists invoices_school_month_idx on public.invoices (school_id, billing_month, student_id);

commit;
