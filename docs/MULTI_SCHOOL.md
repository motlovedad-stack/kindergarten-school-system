# Multi-school support

The app is moving from "one school" to "many schools on one deployment" in phases.
The full plan (in plain language) lives in the project's planning doc. This file records what is
in the code and how to apply each database step.

## Phase 1: schools in the database

`supabase/migrations/20261209000000_schools.sql`

- New `public.schools` table. The school using the app today becomes **School #1** (`school_id = 'SCH-1'`).
- Every app table gets a `school_id` column, filled with `SCH-1` for existing rows, with a foreign key to
  `schools` and an index.
- `school_id` **defaults to `SCH-1`**, so the current app (which does not send `school_id`) keeps working
  and its new rows land in School #1. Phase 2 makes the app set `school_id` and removes the defaults.
- `public.users` is the membership table: one row per person per school. Usernames and auth logins are
  unique per school (`users_school_username_key`, `users_school_auth_key`); setting names are unique per
  school (`school_settings_school_name_key`).
- The app code is unchanged in this phase. `src/lib/repositories/schema.ts` does not list `school_id` yet,
  so reads ignore it and writes rely on the default.

### Test locally (never touches Supabase)

```bash
PGHOST=/tmp/pg PGPORT=5433 PGUSER=postgres bash scripts/test-schools-migration.sh
```

It builds a throwaway database from the existing migration, adds fake data, applies the change, checks
the backfill, uniqueness rules and that rows written the old way still work, then runs the undo and
checks the original data is byte-for-byte the same.

### Applying to the live database (only with the owner's go-ahead)

1. Back up: copy every app table into a private schema, e.g.
   `create schema backup_YYYYMMDD; create table backup_YYYYMMDD.<table> as table public.<table>;`
   and compare row counts. (That schema is not exposed through the API.)
2. Apply `supabase/migrations/20261209000000_schools.sql`.
3. Run `supabase/checks/schools_backfill_check.sql`: `rows_without_school` must be 0 and
   `rows_in_school_1` must equal `total_rows` for every table.
4. Smoke test the live site: log in, clock in/out, open students, billing and settings.

**Applied to the live database on 2026-12-09** (backup in schema `backup_20261209`, check passed: every row in `SCH-1`).

### Undo

Run `supabase/rollback/20261209000000_schools_down.sql`. It refuses to run if any row belongs to a school
other than `SCH-1`, then drops the new columns, indexes and the `schools` table. Existing data is not
changed.
