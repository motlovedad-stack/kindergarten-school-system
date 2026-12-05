# Kindergarten School Management System (MVP)

A mobile-first school management app for a small English kindergarten in Vietnam:
staff accounts and roles, GPS-verified teacher clock-in/clock-out, an admin attendance dashboard with
corrections and an audit trail, working hours and estimated hourly pay, and a basic student directory.

- **Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4
- **Data:** Google Sheets (via a repository layer, ready to swap for PostgreSQL)
- **Auth:** Supabase Auth (passwords, sessions, reset e-mails). No passwords are ever stored in Google Sheets.
- **Time zone:** timestamps stored in UTC, shown in Vietnam time (Asia/Ho_Chi_Minh)

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
for the step-by-step production setup.

## Try it locally in 2 minutes (no Google or Supabase needed)

```bash
npm install
cp .env.example .env.local     # keeps DATA_BACKEND=memory and AUTH_PROVIDER=local
npm run dev
```

Open http://localhost:3000. Demo data is created on first visit (stored in `.data/`, git-ignored).
All demo accounts use the password **`Demo12345`**:

| Username | Role |
|---|---|
| `principal` | Principal (full access) |
| `admin` | Administrator |
| `lan`, `minhanh`, `sarah`, `hoa` | Teachers |

Tip: open the teacher view on your phone over HTTPS, or in Chrome DevTools with device emulation and a
custom geolocation (Sensors panel), to try clock-in. The demo school is at 10.7769, 106.7009.
To reset the demo, stop the server and delete `.data/`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm test` | Unit and service tests (Vitest) |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm run build` / `npm start` | Production build / server |
| `npm run sheets:init` | Creates the Google Sheets tabs and header rows (safe to re-run) |
| `npm run create:principal -- --name "…" --username … --email …` | Creates the first principal account |

## Project layout

```
src/
  app/                     pages, server actions and route handlers
    (auth)/                login, forgot/reset password
    (staff)/me/            teacher mobile dashboard + history
    admin/                 overview, attendance, staff, payroll, students, classes, settings
    api/attendance/export  CSV / Excel export
    api/cron/keepalive     daily job that keeps the Supabase project awake
  lib/
    domain/                pure logic: GPS distance + verdicts, time zone, payroll, permissions
    services/              business rules + RBAC checks + audit logging
    repositories/          interfaces, schema, Google Sheets driver, in-memory driver
    auth/                  auth provider interface: Supabase (prod) and local (dev)
    validation/            zod schemas for every input
  proxy.ts                 session refresh + optimistic login redirect
scripts/                   sheets-init, create-principal
tests/                     Vitest suites
```

## Roles

| | Principal | Administrator | Teacher |
|---|---|---|---|
| Clock in/out, own history, change password | ✓ | ✓ | ✓ |
| Attendance dashboard, corrections, approvals, export | ✓ | ✓ (not their own records) | – |
| Staff accounts and pay rates | ✓ | ✓ (cannot manage principals) | – |
| Students, classes, payroll summary, settings | ✓ | ✓ | – |
