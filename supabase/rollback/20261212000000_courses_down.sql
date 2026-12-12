-- Undo courses and timetable step 1 (supabase/migrations/20261212000000_courses.sql).
-- Removes the new tables (and everything typed into them), the new columns and the new rules.
-- Only run this while the app does not use courses yet (before the next step is deployed),
-- or any courses, timetables, enrollments and invoice lines entered since will be lost.
begin;

drop table if exists public.invoice_lines;
drop table if exists public.enrollments;
drop table if exists public.class_sessions;
drop table if exists public.class_schedules;
drop table if exists public.courses;

drop function if exists app_private.guard_class_sessions();
drop function if exists app_private.teaches_class_any(text, text);

drop index if exists public.classes_school_class_key;
drop index if exists public.students_school_student_key;
drop index if exists public.invoices_school_invoice_key;

alter table public.classes drop constraint if exists classes_kind_check;
alter table public.classes
  drop column if exists kind,
  drop column if exists course_id,
  drop column if exists start_date,
  drop column if exists end_date,
  drop column if exists room,
  drop column if exists capacity,
  drop column if exists teacher_session_rate;
alter table public.student_attendance drop column if exists session_id;
alter table public.staff drop constraint if exists staff_pay_type_check;
alter table public.staff drop column if exists pay_type, drop column if exists session_rate;
alter table public.payroll_summary drop column if exists sessions_count, drop column if exists session_pay;

commit;
