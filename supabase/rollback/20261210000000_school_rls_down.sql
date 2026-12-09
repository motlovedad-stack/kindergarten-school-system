-- Undo multi-school Phase 3 (supabase/migrations/20261210000000_school_rls.sql).
-- Returns to "row level security on, no rules": only the server's master key can read or write.
-- Before running this, set DATA_AS_USER back to false (or unset) and redeploy, or signed-in screens will fail.
begin;

do $$
declare
  r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' and tablename in
    ('schools', 'users', 'staff', 'attendance', 'attendance_audit_log', 'admin_audit_log', 'students', 'classes',
     'student_attendance', 'invoices', 'school_settings', 'payroll_summary') loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end
$$;

drop trigger if exists guard_users on public.users;
drop trigger if exists guard_staff on public.staff;
drop trigger if exists guard_attendance on public.attendance;
drop trigger if exists guard_student_attendance on public.student_attendance;
do $$
declare t text;
begin
  foreach t in array array['users', 'staff', 'attendance', 'students', 'classes', 'student_attendance',
                           'invoices', 'school_settings', 'payroll_summary'] loop
    execute format('drop trigger if exists keep_school on public.%I', t);
  end loop;
end
$$;

revoke select, insert, update on public.schools, public.users, public.staff, public.attendance, public.students,
  public.classes, public.student_attendance, public.invoices, public.school_settings, public.payroll_summary,
  public.attendance_audit_log, public.admin_audit_log from authenticated;

drop schema if exists app_private cascade;
drop index if exists public.users_auth_school_idx;
drop index if exists public.classes_school_teacher_idx;

commit;
