-- Multi-school, Phase 3: the database itself keeps schools apart.
--
-- Until now every table had row level security switched on with no rules, and only the server's
-- master (service role) key could read or write. That key skips these rules, so it keeps working
-- exactly as before. These rules apply to a signed-in person's own login (role "authenticated"),
-- which the app uses for normal screens once DATA_AS_USER=true.
--
-- Because a person's login token is also in their browser, these rules are written so that the token
-- can never do more than the app's own screens allow that person:
--   * nobody sees or changes anything outside the schools they belong to;
--   * principals/admins can read and change their own school's data;
--   * teachers can read their own account, staff record, attendance, the school settings and the classes,
--     students and student attendance of the classes assigned to them; they can only clock themselves
--     in/out (at the current time), take attendance for their classes (last 7 days), and update their
--     own sign-in bookkeeping; payroll, invoices and audit logs are admin-only;
--   * only a principal can create or change a principal account (same rule as the app);
--   * no row can be moved to another school.
--
-- Undo: supabase/rollback/20261210000000_school_rls_down.sql
-- Test: scripts/test-school-rls.sh (local Postgres)

begin;

-- ---------------------------------------------------------------------------
-- Helpers. In a schema the Data API does not expose, so they cannot be called as RPC.
-- security definer: they read public.users without being limited by its own rules (no recursion).
-- ---------------------------------------------------------------------------
create schema if not exists app_private;
revoke all on schema app_private from public;
grant usage on schema app_private to authenticated;

-- The signed-in person's active account at a school (null fields when they have none).
create or replace function app_private.my_account(p_school text, out user_id text, out staff_id text, out role text)
language sql stable security definer set search_path = '' as $$
  select u.user_id, u.staff_id, u.role
  from public.users u
  where u.school_id = p_school
    and u.auth_user_id = (select auth.uid())::text
    and u.auth_user_id <> ''
    and u.account_status = 'active'
  limit 1
$$;

create or replace function app_private.is_member(p_school text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (app_private.my_account(p_school)).role is not null
$$;

create or replace function app_private.is_admin(p_school text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((app_private.my_account(p_school)).role in ('principal', 'admin'), false)
$$;

create or replace function app_private.is_principal(p_school text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((app_private.my_account(p_school)).role = 'principal', false)
$$;

create or replace function app_private.my_staff_id(p_school text) returns text
language sql stable security definer set search_path = '' as $$
  select (app_private.my_account(p_school)).staff_id
$$;

create or replace function app_private.my_user_id(p_school text) returns text
language sql stable security definer set search_path = '' as $$
  select (app_private.my_account(p_school)).user_id
$$;

-- Is this class one of the signed-in teacher's classes?
create or replace function app_private.teaches_class(p_school text, p_class text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.classes c
    where c.school_id = p_school and c.class_id = p_class and c.class_id <> ''
      and c.assigned_teacher = app_private.my_staff_id(p_school)
  )
$$;

revoke all on all functions in schema app_private from public;
grant execute on all functions in schema app_private to authenticated;

-- The anonymous (signed-out) key gets nothing at all.
revoke all on public.schools, public.users, public.staff, public.attendance, public.attendance_audit_log,
  public.admin_audit_log, public.students, public.classes, public.student_attendance, public.invoices,
  public.school_settings, public.payroll_summary from anon;
-- Signed-in people may read/insert/update through the rules below; deleting is never allowed.
grant select on public.schools to authenticated;
grant select, insert, update on public.users, public.staff, public.attendance, public.students, public.classes,
  public.student_attendance, public.invoices, public.school_settings, public.payroll_summary to authenticated;
grant select, insert on public.attendance_audit_log, public.admin_audit_log to authenticated;
revoke delete, truncate on public.users, public.staff, public.attendance, public.students, public.classes,
  public.student_attendance, public.invoices, public.school_settings, public.payroll_summary,
  public.attendance_audit_log, public.admin_audit_log from authenticated;

-- ---------------------------------------------------------------------------
-- Rules (policies)
-- ---------------------------------------------------------------------------
drop policy if exists schools_read on public.schools;
create policy schools_read on public.schools for select to authenticated
  using (app_private.is_member(school_id));

-- users: your own accounts (all your schools, so the app can find them), or everyone at a school you run.
drop policy if exists users_read on public.users;
create policy users_read on public.users for select to authenticated
  using (auth_user_id = (select auth.uid())::text or app_private.is_admin(school_id));
drop policy if exists users_insert on public.users;
create policy users_insert on public.users for insert to authenticated
  with check (app_private.is_admin(school_id));
drop policy if exists users_update on public.users;
create policy users_update on public.users for update to authenticated
  using (app_private.is_admin(school_id) or auth_user_id = (select auth.uid())::text)
  with check (app_private.is_admin(school_id) or auth_user_id = (select auth.uid())::text);

-- staff: your own record, or everyone at a school you run.
drop policy if exists staff_read on public.staff;
create policy staff_read on public.staff for select to authenticated
  using (app_private.is_admin(school_id) or staff_id = app_private.my_staff_id(school_id));
drop policy if exists staff_insert on public.staff;
create policy staff_insert on public.staff for insert to authenticated
  with check (app_private.is_admin(school_id));
drop policy if exists staff_update on public.staff;
create policy staff_update on public.staff for update to authenticated
  using (app_private.is_admin(school_id)) with check (app_private.is_admin(school_id));

-- attendance (staff clock-in/out): your own, or all at a school you run.
drop policy if exists attendance_read on public.attendance;
create policy attendance_read on public.attendance for select to authenticated
  using (app_private.is_admin(school_id) or staff_id = app_private.my_staff_id(school_id));
drop policy if exists attendance_insert on public.attendance;
create policy attendance_insert on public.attendance for insert to authenticated
  with check (app_private.is_admin(school_id) or staff_id = app_private.my_staff_id(school_id));
drop policy if exists attendance_update on public.attendance;
create policy attendance_update on public.attendance for update to authenticated
  using (app_private.is_admin(school_id) or staff_id = app_private.my_staff_id(school_id))
  with check (app_private.is_admin(school_id) or staff_id = app_private.my_staff_id(school_id));

-- audit logs: only admins read them; anyone may add an entry in their own name for their school.
drop policy if exists attendance_audit_read on public.attendance_audit_log;
create policy attendance_audit_read on public.attendance_audit_log for select to authenticated
  using (app_private.is_admin(school_id));
drop policy if exists attendance_audit_insert on public.attendance_audit_log;
create policy attendance_audit_insert on public.attendance_audit_log for insert to authenticated
  with check (
    app_private.is_member(school_id)
    and (changed_by = app_private.my_user_id(school_id) or (changed_by = 'system' and action = 'void_duplicate'))
  );
drop policy if exists admin_audit_read on public.admin_audit_log;
create policy admin_audit_read on public.admin_audit_log for select to authenticated
  using (app_private.is_admin(school_id));
drop policy if exists admin_audit_insert on public.admin_audit_log;
create policy admin_audit_insert on public.admin_audit_log for insert to authenticated
  with check (app_private.is_member(school_id) and changed_by = app_private.my_user_id(school_id));

-- classes / students / student attendance: admins all; teachers only their assigned classes.
drop policy if exists classes_read on public.classes;
create policy classes_read on public.classes for select to authenticated
  using (app_private.is_admin(school_id) or (assigned_teacher <> '' and assigned_teacher = app_private.my_staff_id(school_id)));
drop policy if exists classes_insert on public.classes;
create policy classes_insert on public.classes for insert to authenticated
  with check (app_private.is_admin(school_id));
drop policy if exists classes_update on public.classes;
create policy classes_update on public.classes for update to authenticated
  using (app_private.is_admin(school_id)) with check (app_private.is_admin(school_id));

drop policy if exists students_read on public.students;
create policy students_read on public.students for select to authenticated
  using (app_private.is_admin(school_id) or app_private.teaches_class(school_id, class_id));
drop policy if exists students_insert on public.students;
create policy students_insert on public.students for insert to authenticated
  with check (app_private.is_admin(school_id));
drop policy if exists students_update on public.students;
create policy students_update on public.students for update to authenticated
  using (app_private.is_admin(school_id)) with check (app_private.is_admin(school_id));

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

-- settings: everyone at the school reads them (clock-in needs the school location); admins change them.
drop policy if exists settings_read on public.school_settings;
create policy settings_read on public.school_settings for select to authenticated
  using (app_private.is_member(school_id));
drop policy if exists settings_insert on public.school_settings;
create policy settings_insert on public.school_settings for insert to authenticated
  with check (app_private.is_admin(school_id));
drop policy if exists settings_update on public.school_settings;
create policy settings_update on public.school_settings for update to authenticated
  using (app_private.is_admin(school_id)) with check (app_private.is_admin(school_id));

-- invoices and payroll: admins only.
drop policy if exists invoices_admin on public.invoices;
create policy invoices_admin on public.invoices for all to authenticated
  using (app_private.is_admin(school_id)) with check (app_private.is_admin(school_id));
drop policy if exists payroll_admin on public.payroll_summary;
create policy payroll_admin on public.payroll_summary for all to authenticated
  using (app_private.is_admin(school_id)) with check (app_private.is_admin(school_id));

-- ---------------------------------------------------------------------------
-- Checks that rules alone cannot express. They only apply to signed-in logins
-- (current_user = 'authenticated'); the server's master key is unaffected.
-- ---------------------------------------------------------------------------

-- No row may move to another school.
create or replace function app_private.keep_school() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and new.school_id is distinct from old.school_id then
    raise exception 'school_id cannot be changed' using errcode = '42501';
  end if;
  return new;
end
$$;

do $$
declare t text;
begin
  foreach t in array array['users', 'staff', 'attendance', 'students', 'classes', 'student_attendance',
                           'invoices', 'school_settings', 'payroll_summary'] loop
    execute format('drop trigger if exists keep_school on public.%I', t);
    execute format('create trigger keep_school before update on public.%I for each row execute function app_private.keep_school()', t);
  end loop;
end
$$;

-- users: a non-admin may only touch their own sign-in bookkeeping; only a principal manages principal accounts.
create or replace function app_private.guard_users() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_op = 'UPDATE' and not app_private.is_admin(old.school_id) then
    if (new.user_id, new.auth_user_id, new.email, new.username, new.role, new.staff_id, new.account_status, new.created_at)
       is distinct from
       (old.user_id, old.auth_user_id, old.email, old.username, old.role, old.staff_id, old.account_status, old.created_at)
       or (new.must_change_password and not old.must_change_password) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    return new;
  end if;
  if (new.role = 'principal' or (tg_op = 'UPDATE' and old.role = 'principal'))
     and not app_private.is_principal(new.school_id) then
    raise exception 'only a principal can manage principal accounts' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists guard_users on public.users;
create trigger guard_users before insert or update on public.users
  for each row execute function app_private.guard_users();

create or replace function app_private.guard_staff() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if (new.role = 'principal' or (tg_op = 'UPDATE' and old.role = 'principal'))
     and not app_private.is_principal(new.school_id) then
    raise exception 'only a principal can manage principal accounts' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists guard_staff on public.staff;
create trigger guard_staff before insert or update on public.staff
  for each row execute function app_private.guard_staff();

-- attendance: a non-admin can only clock in/out now, and cannot approve or edit their own records,
-- matching what the app's clock-in/clock-out does.
create or replace function app_private.guard_attendance() returns trigger
language plpgsql set search_path = '' as $$
declare
  slack constant interval := interval '10 minutes';
  minutes double precision;
begin
  if current_user <> 'authenticated' or app_private.is_admin(new.school_id) then return new; end if;
  if tg_op = 'INSERT' then
    if new.source <> 'self' or new.approval_status <> 'pending' or new.clock_out_timestamp <> ''
       or new.clock_in_timestamp = '' or abs(extract(epoch from (new.clock_in_timestamp::timestamptz - now()))) > extract(epoch from slack) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    return new;
  end if;
  -- The app voids a duplicate clock-in it created a moment ago: only the status may change.
  if old.approval_status = 'pending' and old.clock_out_timestamp = '' and new.approval_status = 'void' then
    if (new.clock_in_timestamp, new.clock_out_timestamp, new.staff_id, new.attendance_date, new.total_working_minutes)
       is distinct from (old.clock_in_timestamp, old.clock_out_timestamp, old.staff_id, old.attendance_date, old.total_working_minutes) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    return new;
  end if;
  -- Clock-out: only once, at the current time, on an open record; clock-in details stay as they were.
  if old.clock_out_timestamp <> '' or old.approval_status <> 'pending' or new.clock_out_timestamp = ''
     or abs(extract(epoch from (new.clock_out_timestamp::timestamptz - now()))) > extract(epoch from slack)
     or (new.attendance_id, new.staff_id, new.attendance_date, new.clock_in_timestamp, new.clock_in_latitude,
         new.clock_in_longitude, new.clock_in_accuracy, new.clock_in_distance, new.clock_in_status, new.source,
         new.client_request_id, new.created_at)
        is distinct from
        (old.attendance_id, old.staff_id, old.attendance_date, old.clock_in_timestamp, old.clock_in_latitude,
         old.clock_in_longitude, old.clock_in_accuracy, old.clock_in_distance, old.clock_in_status, old.source,
         old.client_request_id, old.created_at) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  minutes := extract(epoch from (new.clock_out_timestamp::timestamptz - new.clock_in_timestamp::timestamptz)) / 60;
  if new.total_working_minutes is null or abs(new.total_working_minutes - greatest(0, round(minutes))) > 1 then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- Auto-approval only for a clock-in and clock-out both verified at the school.
  if new.approval_status = 'approved' and not (new.clock_in_status = 'verified' and new.clock_out_status = 'verified') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if new.approval_status not in ('pending', 'approved') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists guard_attendance on public.attendance;
create trigger guard_attendance before insert or update on public.attendance
  for each row execute function app_private.guard_attendance();

-- student attendance: teachers may record for today and the previous 7 days (Vietnam time), in their own name.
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
drop trigger if exists guard_student_attendance on public.student_attendance;
create trigger guard_student_attendance before insert or update on public.student_attendance
  for each row execute function app_private.guard_student_attendance();

-- Helpers used by the rules: look-ups by login and class.
create index if not exists users_auth_school_idx on public.users (auth_user_id, school_id);
create index if not exists classes_school_teacher_idx on public.classes (school_id, assigned_teacher);

commit;
