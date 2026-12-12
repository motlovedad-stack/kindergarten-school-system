-- Undo 20261213000000_course_teacher_rules.sql: puts back the rules from 20261210000000_school_rls.sql.
-- Run this before supabase/rollback/20261212000000_courses_down.sql.

drop policy if exists students_read on public.students;
create policy students_read on public.students for select to authenticated
  using (app_private.is_admin(school_id) or app_private.teaches_class(school_id, class_id));

drop policy if exists student_attendance_read on public.student_attendance;
create policy student_attendance_read on public.student_attendance for select to authenticated
  using (app_private.is_admin(school_id) or app_private.teaches_class(school_id, class_id));
drop policy if exists student_attendance_insert on public.student_attendance;
create policy student_attendance_insert on public.student_attendance for insert to authenticated
  with check (app_private.is_admin(school_id) or app_private.teaches_class(school_id, class_id));
drop policy if exists student_attendance_update on public.student_attendance;
create policy student_attendance_update on public.student_attendance for update to authenticated
  using (app_private.is_admin(school_id) or app_private.teaches_class(school_id, class_id))
  with check (app_private.is_admin(school_id) or app_private.teaches_class(school_id, class_id));

-- The attendance guard as it was.
create or replace function app_private.guard_student_attendance() returns trigger
language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if current_user <> 'authenticated' or app_private.is_admin(new.school_id) then return new; end if;
  if new.date !~ '^\d{4}-\d{2}-\d{2}$' or new.date::date > today or new.date::date < today - 7
     or new.marked_by <> app_private.my_staff_id(new.school_id)
     or not exists (select 1 from public.students s
                    where s.school_id = new.school_id and s.student_id = new.student_id and s.class_id = new.class_id)
     or (tg_op = 'UPDATE' and (new.student_id, new.date) is distinct from (old.student_id, old.date)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return new;
end
$$;

drop function if exists app_private.teaches_enrolled_student(text, text);
