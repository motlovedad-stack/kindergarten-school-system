-- Undo multi-school Phase 1 (supabase/migrations/20261209000000_schools.sql).
-- Removes the school columns, indexes and the schools table. No other data is touched.
-- Only safe while every school_id is still 'SCH-1' (that is, before a second school exists):
-- the guard below stops the undo if any row belongs to another school.

begin;

do $$
declare
  t text;
  n bigint;
begin
  foreach t in array array[
    'users', 'staff', 'attendance', 'attendance_audit_log', 'admin_audit_log', 'students',
    'classes', 'student_attendance', 'invoices', 'school_settings', 'payroll_summary'
  ] loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = t and column_name = 'school_id') then
      execute format('select count(*) from public.%I where school_id <> %L', t, 'SCH-1') into n;
      if n > 0 then
        raise exception 'public.% has % rows for a school other than SCH-1; undo stopped', t, n;
      end if;
    end if;
  end loop;
end
$$;

drop index if exists public.users_school_username_key;
drop index if exists public.users_school_auth_key;
drop index if exists public.school_settings_school_name_key;
drop index if exists public.attendance_school_staff_idx;
drop index if exists public.attendance_school_date_idx;
drop index if exists public.student_attendance_school_date_idx;
drop index if exists public.invoices_school_month_idx;

do $$
declare
  t text;
begin
  foreach t in array array[
    'users', 'staff', 'attendance', 'attendance_audit_log', 'admin_audit_log', 'students',
    'classes', 'student_attendance', 'invoices', 'school_settings', 'payroll_summary'
  ] loop
    -- dropping the column also drops its foreign key and index
    execute format('alter table public.%I drop column if exists school_id', t);
  end loop;
end
$$;

drop table if exists public.schools;

commit;
