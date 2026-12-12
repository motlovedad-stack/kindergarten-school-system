-- Courses step 3 (docs/COURSES.md): let the teacher of a course class read its students and take
-- attendance for its lessons. Before this, a teacher could only read the students of their kindergarten
-- (homeroom) class and take attendance there, so a course teacher's lesson sheet stayed empty.
--
-- Only widens two existing rules and the attendance guard, for teachers. Admins are unchanged. Nothing is added to or removed
-- from any table. Needs 20261212000000_courses.sql (app_private.teaches_class_any). Safe to run twice.
-- Undo: supabase/rollback/20261213000000_course_teacher_rules_down.sql

-- Is this student in (enrolled, or paused in) a class the signed-in teacher teaches?
create or replace function app_private.teaches_enrolled_student(p_school text, p_student text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.enrollments e
    where e.school_id = p_school and e.student_id = p_student and e.status in ('active', 'paused')
      and app_private.teaches_class_any(p_school, e.class_id)
  )
$$;
revoke all on function app_private.teaches_enrolled_student(text, text) from public;
grant execute on function app_private.teaches_enrolled_student(text, text) to authenticated;

-- students: admins all; a teacher reads the students of their homeroom class and of the course classes they teach.
drop policy if exists students_read on public.students;
create policy students_read on public.students for select to authenticated
  using (app_private.is_admin(school_id) or app_private.teaches_class(school_id, class_id)
         or app_private.teaches_enrolled_student(school_id, student_id));

-- student attendance: a teacher reads and writes the marks of any class they teach (homeroom teacher,
-- or teacher of one of its weekly slots or lessons). teaches_class_any includes the homeroom teacher,
-- so daily attendance works exactly as before.
drop policy if exists student_attendance_read on public.student_attendance;
create policy student_attendance_read on public.student_attendance for select to authenticated
  using (app_private.is_admin(school_id) or app_private.teaches_class_any(school_id, class_id));
drop policy if exists student_attendance_insert on public.student_attendance;
create policy student_attendance_insert on public.student_attendance for insert to authenticated
  with check (app_private.is_admin(school_id) or app_private.teaches_class_any(school_id, class_id));
drop policy if exists student_attendance_update on public.student_attendance;
create policy student_attendance_update on public.student_attendance for update to authenticated
  using (app_private.is_admin(school_id) or app_private.teaches_class_any(school_id, class_id))
  with check (app_private.is_admin(school_id) or app_private.teaches_class_any(school_id, class_id));

-- The guard on teachers' attendance writes. Daily marks are checked exactly as before. A lesson mark
-- (session_id set) must be for a lesson of that class on that date, for a student enrolled in the class,
-- within the same 7 days, signed as the teacher; an update cannot move it to another lesson.
create or replace function app_private.guard_student_attendance() returns trigger
language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if current_user <> 'authenticated' or app_private.is_admin(new.school_id) then return new; end if;
  if new.date !~ '^\d{4}-\d{2}-\d{2}$' or new.date::date > today or new.date::date < today - 7
     or new.marked_by <> app_private.my_staff_id(new.school_id)
     or (tg_op = 'UPDATE' and (new.student_id, new.date, new.session_id) is distinct from (old.student_id, old.date, old.session_id)) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(new.session_id, '') = '' then
    if not exists (select 1 from public.students s
                   where s.school_id = new.school_id and s.student_id = new.student_id and s.class_id = new.class_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  elsif not exists (select 1 from public.class_sessions se
                    where se.school_id = new.school_id and se.session_id = new.session_id
                      and se.class_id = new.class_id and se.date = new.date and se.status <> 'cancelled')
     or not exists (select 1 from public.enrollments e
                    where e.school_id = new.school_id and e.student_id = new.student_id
                      and e.class_id = new.class_id and e.status in ('active', 'paused')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return new;
end
$$;
