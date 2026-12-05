# Kindergarten School Management System — Architecture (MVP)

Status: MVP implemented. Last updated 2026-12-05.

## 1. Environment inspected

- No existing repository was attached, so this is a new codebase (`school-mvp`).
- Toolchain available: Node.js 22, npm 10, git 2.43.
- Current library versions used: Next.js 16.5 (App Router), React 19.3, Tailwind CSS 4.3,
  TypeScript 5, `googleapis` (Sheets v4), `@supabase/ssr` + `@supabase/supabase-js`, `zod` 4, Vitest.

## 2. Proposed architecture

```
 Browser (mobile teacher UI / desktop admin UI)
        │  HTTPS only (GPS needs a secure context)
        ▼
 Next.js on Vercel (Node runtime)
  ├─ src/proxy.ts            refreshes the auth session cookie, redirects anonymous users
  ├─ src/app/**              pages (Server Components) + Server Actions + route handlers
  ├─ src/lib/services/**     business logic + RBAC checks + audit logging   ◄── the only place rules live
  ├─ src/lib/domain/**       pure functions: geo distance, GPS verdicts, durations, payroll, time zones
  ├─ src/lib/repositories/** interfaces (UserRepo, StaffRepo, AttendanceRepo, …)
  │     ├─ sheets/           Google Sheets implementation (service account, retries, row lookup by ID)
  │     └─ memory/           in-memory / JSON-file implementation for tests and local demo
  └─ src/lib/auth/**         AuthProvider interface
        ├─ supabase/         production: Supabase Auth (passwords, sessions, reset e-mails)
        └─ local/            development only: scrypt hashes in .data/, refused in production
        │
        ├──► Google Sheets API  (business data — service account, never exposed to browser)
        └──► Supabase Auth      (credentials and sessions only — no business data)
```

Key rules:
- UI never talks to Google or Supabase admin APIs directly. Every read/write goes through a service
  function that first resolves the current user and checks their role.
- Services depend only on repository interfaces. Moving to PostgreSQL = writing `repositories/postgres/`
  and switching `DATA_BACKEND=postgres`; services, pages and tests stay unchanged.
- Rows are identified by generated IDs (`ATT-…`, `STF-…`, ULID-style), never by row numbers.
  Rows are never deleted (deactivate / void instead), so row positions stay stable.

## 3. Technology choices

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js 16 App Router + TypeScript | One deployable for UI + server code, server actions keep secrets server-side |
| Styling | Tailwind CSS 4 | Fast to build a clean, mobile-first UI without a heavy component library |
| Validation | zod | Same schema validates every server action input |
| Business data | Google Sheets API v4 via service account | Required for MVP; spreadsheet shared only with the service account + school owners |
| Auth | Supabase Auth (free tier) | Proper password hashing (bcrypt), sessions with refresh tokens, reset e-mails, admin user API. Holds no school data. Same platform offers PostgreSQL for the later migration |
| Export | CSV (UTF-8 BOM so Excel opens Vietnamese names correctly) + .xlsx via exceljs | |
| Tests | Vitest (domain + services against in-memory repos) | Rules are tested without Google/Supabase |
| Hosting | Vercel (Hobby or Pro) | HTTPS by default, env var management, daily cron (used as a Supabase keep-alive) |

Running cost estimate: Vercel Hobby $0 (note: Hobby is for non-commercial use; a school should use
Pro, ~$20/month), Supabase free $0, Google Sheets $0.

Known trade-off: Supabase free projects pause after 7 days without activity (e.g. Tết holiday).
Mitigation: a daily Vercel cron hits `/api/cron/keepalive`, which makes one Supabase call.

## 4. Database structure (Google Sheets tabs)

All timestamps are ISO-8601 UTC strings (`2026-12-05T01:02:03.000Z`). Dates (`attendance_date`) are the
Vietnam local calendar date (`YYYY-MM-DD`). Money is integer VND. Header row = column names below; the app
validates headers on startup and `npm run sheets:init` creates missing tabs/headers.

**Users** — links an auth account to a staff member. No passwords.
`user_id, auth_user_id, email, username, role (principal|admin|teacher), staff_id, account_status (active|disabled), must_change_password, created_at, updated_at, last_login_at`

**Staff**
`staff_id, full_name, email, username, phone, job_title, role, employment_status (active|inactive), hourly_rate, start_date, profile_picture_url, created_at, updated_at`

**Attendance** (one row per shift)
`attendance_id, staff_id, attendance_date, clock_in_timestamp, clock_in_latitude, clock_in_longitude, clock_in_accuracy, clock_in_distance, clock_in_status, clock_out_timestamp, clock_out_latitude, clock_out_longitude, clock_out_accuracy, clock_out_distance, clock_out_status, total_working_minutes, approval_status (pending|approved|rejected|void), source (self|manual), client_request_id, clock_out_request_id, notes, created_at, updated_at`

GPS status values: `verified`, `outside_radius`, `low_accuracy`, `stale_position`, `location_unavailable`.

**Attendance_Audit_Log** (append-only)
`audit_id, attendance_id, action (clock_in|clock_out|correct|create_manual|approve|reject|void_duplicate), old_value (JSON), new_value (JSON), changed_by (user_id), reason, timestamp`

**Admin_Audit_Log** (append-only, added for staff/user/student/settings changes)
`audit_id, entity_type, entity_id, action, old_value, new_value, changed_by, reason, timestamp`

**Students**
`student_id, full_name, date_of_birth, gender, class_id, parent_name, parent_phone, parent_email, emergency_contact_name, emergency_contact_phone, enrollment_date, status, created_at, updated_at`

**Classes**
`class_id, class_name, age_group, assigned_teacher (staff_id), status`

**School_Settings** (key/value)
`setting_id, setting_name, setting_value` — `school_name, school_latitude, school_longitude, attendance_radius_m (200), gps_accuracy_threshold_m (100), max_position_age_s (120), auto_approve_verified (true), work_start_time (blank = late tracking off), late_grace_minutes`

**Payroll_Summary**
`payroll_id, staff_id, period_start, period_end, approved_minutes, pending_records, hourly_rate, estimated_salary, approval_status (draft|final), generated_by, generated_at`

## 5. Authentication approach

- Supabase Auth stores credentials. Admins create accounts in the app; the server calls the Supabase admin API
  with the service-role key (server only) and writes the matching Users + Staff rows.
- **Email or username login:** the login form posts to a server action. If the identifier has no `@`, the server
  looks up the username in the Users tab and signs in with the linked e-mail. Every failure returns the same
  generic message, so the form never reveals whether an account or username exists.
- **Staff without e-mail:** an internal address `username@staff.invalid` is used; such staff reset passwords through
  an admin (admin sets a temporary password, user must change it at next login).
- **Password reset:** "Forgot password" accepts e-mail or username, always answers "if the account exists we sent a
  link", and uses Supabase's reset e-mail → `/auth/reset` page to set a new password.
- **Change password:** requires the current password.
- **Sessions:** HTTP-only, Secure, SameSite=Lax cookies managed by `@supabase/ssr`; refreshed in `proxy.ts`.
  The app also enforces a maximum session age per role (default 12 h for principal/admin, 14 days for teachers on
  their own phones) and checks `account_status` on every request, so disabling a user takes effect immediately.
- **RBAC:** `requireRole()` in the service layer on every action and page; navigation hiding is only cosmetic.
  Teachers can only clock in/out and read their own records; there is no code path that lets them edit attendance.

| Capability | Principal | Admin | Teacher |
|---|---|---|---|
| Own dashboard, clock in/out, own history, change password | ✓ | ✓ | ✓ |
| View/correct/approve attendance, export | ✓ | ✓ | – |
| Manage staff & accounts, pay rates | ✓ | ✓ (cannot create/modify principals) | – |
| Students & classes | ✓ | ✓ | – |
| Payroll summary | ✓ | ✓ | – |
| School settings (location, radius) | ✓ | ✓ | – |

## 6. Attendance logic

- Clock in: browser asks for one GPS fix (`getCurrentPosition`, high accuracy, no tracking). The server stamps time,
  computes Haversine distance to the school, assigns a GPS status, and appends a row. Permission denied still records
  the clock-in with `location_unavailable` (flagged, never silently rejected).
- Clock out: matches today's open record for that staff member, computes minutes, sets approval status:
  both events `verified` and auto-approve on → `approved`; otherwise `pending` for admin review.
- An open record from a previous day is a "missing clock-out": it no longer blocks a new clock-in and appears in the
  admin exceptions list.
- Duplicate protection: button disabled while submitting, a client request ID (idempotency key) per tap, a per-staff
  in-process lock, and a write-then-verify step that voids a duplicate open row if two server instances race.
  (PostgreSQL will replace this with a unique partial index.)
- Every change (including clock in/out) writes an Attendance_Audit_Log row with old and new values, who, when and why.

## 7. Reliability with Google Sheets

- Exponential back-off retries on 429 / 5xx / network errors; reads are batched (one `values.get` per tab per request).
- Expected volume is small (≈20 staff × ~260 days ≈ 5,200 attendance rows/year), well within Sheets limits.
- Structured server logs (JSON) with action names and IDs only — no names, phone numbers, coordinates or tokens.

## 8. Milestones

1. Architecture + project skeleton + repository interfaces + in-memory backend
2. Google Sheets backend + `sheets:init` script
3. Auth (Supabase + local dev provider), RBAC, login/logout/change/reset password
4. Teacher mobile dashboard + GPS capture + distance verification
5. Admin dashboard: today overview, attendance table, filters, details, corrections, approvals, manual entry, export
6. Staff management + account provisioning
7. Working hours + payroll summary
8. Student + class directory
9. Tests, security review, docs, deployment guide

## 9. Known limitations (MVP)

- Google Sheets has no transactions. Duplicate clock-ins are prevented by idempotency keys, a per-instance lock
  and a write-then-verify step; two different server instances racing within the same second could still both
  write, in which case the later row is automatically voided and audited.
- Hourly rates have no history: a payroll summary snapshots the rate at generation time.
- The per-IP login throttle is per server instance; Supabase's own rate limits are the main protection.
- No offline mode: clock-in needs an internet connection.
- Profile pictures are URLs only (no upload storage in this version).
