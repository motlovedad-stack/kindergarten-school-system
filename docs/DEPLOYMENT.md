# Deployment guide

This takes about 45–60 minutes the first time. You will create:

1. A Google Cloud service account and a Google Sheet (business data)
2. A Supabase project (passwords, sessions, password-reset e-mails)
3. A Vercel project (hosting, HTTPS, daily keep-alive job)

Nothing here can be done by the app for you: each step needs your own accounts. Never paste keys into the
code, chat messages or the spreadsheet. They belong only in `.env.local` (your computer) and Vercel's
Environment Variables.

> Pick **Singapore** as the region wherever you can (Supabase, Vercel `sin1` is preset in `vercel.json`).
> It is the closest region to Vietnam.

---

## 1. Google Sheets

### 1.1 Create the service account
1. Go to <https://console.cloud.google.com/> and create a project, e.g. `school-manager`.
2. **APIs & Services → Library →** search **Google Sheets API → Enable**.
3. **IAM & Admin → Service Accounts → Create service account**, name it `school-sheets`.
   Skip the "grant access" steps: the account needs **no project roles** (least privilege).
4. Open the new account → **Keys → Add key → Create new key → JSON**. A file downloads.
   Treat it like a password. If your organisation blocks key creation, ask your Google Workspace admin.
5. From the JSON file you need two values: `client_email` and `private_key`.

### 1.2 Create the spreadsheet
1. Create a new Google Sheet, e.g. `School Manager – Data`, in the school's Google account.
2. **Share →** add the service account's `client_email` as **Editor**. Untick "Notify people".
3. Make sure **General access** is **Restricted** (never "Anyone with the link"). Only the principal
   (and optionally one trusted admin) should have direct access.
4. Copy the spreadsheet ID from the URL: `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`.

### 1.3 Create the tabs
On your computer, in the project folder:

```bash
cp .env.example .env.local
# edit .env.local: DATA_BACKEND=sheets, GOOGLE_SPREADSHEET_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY
npm install
npm run sheets:init
```

This creates the tabs `Users, Staff, Attendance, Attendance_Audit_Log, Admin_Audit_Log, Students, Classes,
School_Settings, Payroll_Summary` with header rows. It is safe to run again later (it only adds missing tabs
or columns). You can delete the empty `Sheet1` tab.

**Rules for people who open the sheet directly:** don't delete rows, don't rename header cells, and don't edit
the ID columns. Rows are matched by ID, so sorting or adding columns at the end is fine. Corrections to
attendance should be made in the app so they are audited.

---

## 2. Supabase Auth

1. Create a project at <https://supabase.com/dashboard> (region **Southeast Asia (Singapore)**). The database
   itself is not used for school data in this version.
2. **Authentication → Sign In / Providers**
   - **Email**: enabled.
   - **Allow new users to sign up**: **OFF**. Only administrators create accounts (through the app).
3. **Authentication → URL Configuration**
   - **Site URL**: your production URL, e.g. `https://school.example.vn` (or the Vercel URL).
   - **Redirect URLs**: add `https://<your-domain>/reset-password` and `http://localhost:3000/reset-password`.
4. **Authentication → Emails → Templates → Reset Password**: replace the link in the template with
   ```html
   <a href="{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&type=recovery">Choose a new password</a>
   ```
   (The app verifies the token only when the new password is submitted, so e-mail link scanners cannot use it up.)
5. **Authentication → Emails → SMTP Settings**: set up a custom SMTP sender (for example Resend, Brevo or
   Google Workspace SMTP). Supabase's built-in mailer is only for testing and won't deliver reliably to staff.
   Staff without an e-mail address don't need this: an admin sets a temporary password for them in the app.
6. **Project Settings → API Keys**: copy
   - the **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
   - the **publishable** key (or legacy `anon` key) → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - the **secret** key (or legacy `service_role` key) → `SUPABASE_SERVICE_ROLE_KEY` (**secret, server only**)
7. Optional: **Authentication → Rate Limits**. Sign-ins are made from the app's server, so all staff share the
   server's IP address. The defaults are fine for ~20 staff because teachers stay signed in for 14 days; raise
   the sign-in limit if many staff sign in within the same few minutes.

### Create the first principal
With `.env.local` set to `DATA_BACKEND=sheets` and `AUTH_PROVIDER=supabase`:

```bash
npm run create:principal -- --name "Tran Thi Mai" --username principal --email principal@yourschool.vn
```

Enter a strong password when asked. Everyone else is created by the principal or an administrator in
**Staff → Add staff** inside the app.

---

## 3. Vercel

1. Push this repository to GitHub (already done if you're reading it there).
2. At <https://vercel.com/new>, import the repository. Framework: Next.js (auto-detected).
   A school is a commercial organisation, so use a **Pro** plan (Hobby is for personal, non-commercial use).
3. **Settings → Environment Variables** (Production, and Preview if you use it):

   | Name | Value |
   |---|---|
   | `DATA_BACKEND` | `sheets` |
   | `AUTH_PROVIDER` | `supabase` |
   | `APP_URL` | `https://<your-domain>` |
   | `GOOGLE_SPREADSHEET_ID` | from step 1.2 |
   | `GOOGLE_SERVICE_ACCOUNT_EMAIL` | `client_email` from the JSON key |
   | `GOOGLE_PRIVATE_KEY` | `private_key` from the JSON key, pasted as-is including `\n` |
   | `NEXT_PUBLIC_SUPABASE_URL` | from step 2.6 |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | from step 2.6 |
   | `SUPABASE_SERVICE_ROLE_KEY` | from step 2.6 (mark as **Sensitive**) |
   | `CRON_SECRET` | a long random string, e.g. output of `openssl rand -hex 32` |
   | `SESSION_MAX_HOURS_ADMIN` | `12` (optional) |
   | `SESSION_MAX_DAYS_TEACHER` | `14` (optional) |

4. Deploy. HTTPS is automatic (required for phone GPS).
5. Optional custom domain: **Settings → Domains**. Then update `APP_URL` and Supabase's Site URL / Redirect URLs.
6. The daily cron in `vercel.json` calls `/api/cron/keepalive` at 08:00 Vietnam time, which keeps the free
   Supabase project from pausing during holidays. Check it under **Settings → Cron Jobs**.

---

## 4. First-day setup in the app

1. Sign in as the principal.
2. **Settings**: enter the school name; stand inside the school with your phone and press
   **Use my current location** (or paste coordinates from Google Maps); set the radius (e.g. 200 m) and the
   accuracy threshold (e.g. 100 m); optionally set the work start time for late tracking. Save.
3. **Staff → Add staff** for each teacher and admin. Give each person their username and temporary password
   in person; they choose their own password at first sign-in.
4. **Classes** and **Students**: add classes, then students.
5. Ask each teacher to open the site on their phone, sign in, allow location when asked, and tap **Clock in**.
   On iPhone and Android they can use "Add to Home Screen" for one-tap access.

## 5. Pre-launch checklist

- [ ] Spreadsheet general access is **Restricted**; only the service account and the principal can open it
- [ ] Supabase **sign-ups are disabled**
- [ ] Reset-password e-mail template updated and SMTP configured (send yourself a test reset)
- [ ] `SUPABASE_SERVICE_ROLE_KEY` and `GOOGLE_PRIVATE_KEY` are only in Vercel (not in Git, not in chat)
- [ ] School location and radius are set; a test clock-in at school shows **Verified**
- [ ] A test teacher cannot open `/admin` (they see "You don't have access")
- [ ] Cron job shows a successful run the next morning

## 6. Operations

- **Backups:** Google Sheets keeps version history (File → Version history). For extra safety, download a copy
  (File → Download → .xlsx) each month after payroll.
- **Logs:** Vercel → Logs. The app logs action names and IDs only, never names, phone numbers, coordinates or
  passwords.
- **Staff leaving:** use **Deactivate** on their staff page. Never delete rows; their attendance and payroll
  history are kept.
- **Rotating keys:** create a new Google key / Supabase secret key, update Vercel, redeploy, then revoke the old one.

## 7. Moving to PostgreSQL later

Services only use the repository interfaces in `src/lib/repositories/types.ts`. To migrate:

1. Create tables matching `src/lib/repositories/schema.ts` (add a unique partial index on
   `attendance(staff_id) WHERE clock_out_timestamp IS NULL AND approval_status <> 'void'`).
2. Implement `TableDriver` (or the repositories directly) for Postgres and add `DATA_BACKEND=postgres` in
   `src/lib/repositories/index.ts`.
3. Copy the data over with a one-off script that reads each sheet tab and inserts rows (IDs stay the same).
4. Run the test suite against the new backend, switch the env var, and keep the sheet read-only as an archive.
