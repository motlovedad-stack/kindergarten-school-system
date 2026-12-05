import { Field } from "@/components/ui";
import type { Staff } from "@/lib/domain/types";

export function StaffFields({ s, fields, canPrincipal }: { s?: Partial<Staff>; fields?: Record<string, string>; canPrincipal: boolean }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Field label="Full name" name="full_name" error={fields?.full_name}><input id="full_name" name="full_name" defaultValue={s?.full_name} className="field" required maxLength={120} /></Field>
      <Field label="Username" name="username" error={fields?.username} hint="Used to sign in. Lowercase letters, numbers, dot, dash."><input id="username" name="username" defaultValue={s?.username} className="field" required autoCapitalize="none" pattern="[A-Za-z0-9._\-]{3,32}" maxLength={32} /></Field>
      <Field label="E-mail (optional)" name="email" error={fields?.email} hint="Needed for self-service password reset."><input id="email" type="email" name="email" defaultValue={s?.email} className="field" maxLength={200} /></Field>
      <Field label="Phone" name="phone" error={fields?.phone}><input id="phone" type="tel" name="phone" defaultValue={s?.phone} className="field" maxLength={20} /></Field>
      <Field label="Job title" name="job_title" error={fields?.job_title}><input id="job_title" name="job_title" defaultValue={s?.job_title} className="field" maxLength={80} /></Field>
      <Field label="Role" name="role" error={fields?.role}>
        <select id="role" name="role" defaultValue={s?.role ?? "teacher"} className="field">
          <option value="teacher">Teacher</option>
          <option value="admin">Administrator</option>
          {(canPrincipal || s?.role === "principal") && <option value="principal">Principal</option>}
        </select>
      </Field>
      <Field label="Hourly pay rate (VND)" name="hourly_rate" error={fields?.hourly_rate}><input id="hourly_rate" type="number" inputMode="numeric" min={0} step={1000} name="hourly_rate" defaultValue={s?.hourly_rate ?? 0} className="field" required /></Field>
      <Field label="Employment start date" name="start_date" error={fields?.start_date}><input id="start_date" type="date" name="start_date" defaultValue={s?.start_date} className="field" /></Field>
      <Field label="Profile picture URL (optional)" name="profile_picture_url" error={fields?.profile_picture_url}><input id="profile_picture_url" type="url" name="profile_picture_url" defaultValue={s?.profile_picture_url} className="field" placeholder="https://…" /></Field>
    </div>
  );
}
