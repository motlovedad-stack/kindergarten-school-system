"use client";

import { useActionState } from "react";
import Link from "next/link";
import { saveStudentAction } from "@/app/actions/admin";
import { Alert, Button, Card, Field } from "@/components/ui";
import type { SchoolClass, Student } from "@/lib/domain/types";

export function StudentForm({ student, classes }: { student?: Student; classes: SchoolClass[] }) {
  const [state, action, pending] = useActionState(saveStudentAction.bind(null, student?.student_id ?? null), null);
  const f = state && !state.ok ? state.fields : undefined;
  if (state?.ok && !student)
    return (
      <Card className="max-w-2xl space-y-3 p-5">
        <Alert tone="green">{state.message}</Alert>
        <div className="flex gap-4"><Link className="font-medium text-brand-700" href={`/admin/students/${state.data}`}>Open record</Link><button type="button" className="font-medium text-brand-700" onClick={() => window.location.reload()}>Add another</button></div>
      </Card>
    );
  const s = student;
  return (
    <Card className="max-w-3xl p-5">
      <form action={action} className="space-y-5">
        {state && !state.ok && <Alert>{state.error}</Alert>}
        {state?.ok && <Alert tone="green">{state.message}</Alert>}
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Full name" name="full_name" error={f?.full_name}><input id="full_name" name="full_name" defaultValue={s?.full_name} className="field" required maxLength={120} /></Field>
          <Field label="Date of birth" name="date_of_birth" error={f?.date_of_birth}><input id="date_of_birth" type="date" name="date_of_birth" defaultValue={s?.date_of_birth} className="field" /></Field>
          <Field label="Gender" name="gender">
            <select id="gender" name="gender" defaultValue={s?.gender ?? ""} className="field"><option value="">—</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select>
          </Field>
          <Field label="Class" name="class_id" error={f?.class_id}>
            <select id="class_id" name="class_id" defaultValue={s?.class_id ?? ""} className="field"><option value="">Not assigned</option>{classes.map((c) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}</select>
          </Field>
          <Field label="Enrollment date" name="enrollment_date" error={f?.enrollment_date}><input id="enrollment_date" type="date" name="enrollment_date" defaultValue={s?.enrollment_date} className="field" /></Field>
          <Field label="Status" name="status">
            <select id="status" name="status" defaultValue={s?.status ?? "active"} className="field"><option value="active">Active</option><option value="inactive">Inactive</option></select>
          </Field>
        </div>
        <h3 className="border-t border-slate-100 pt-4 font-semibold">Parent / guardian</h3>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Name" name="parent_name" error={f?.parent_name}><input id="parent_name" name="parent_name" defaultValue={s?.parent_name} className="field" maxLength={120} /></Field>
          <Field label="Phone" name="parent_phone" error={f?.parent_phone}><input id="parent_phone" type="tel" name="parent_phone" defaultValue={s?.parent_phone} className="field" maxLength={20} /></Field>
          <Field label="E-mail" name="parent_email" error={f?.parent_email}><input id="parent_email" type="email" name="parent_email" defaultValue={s?.parent_email} className="field" maxLength={200} /></Field>
        </div>
        <h3 className="border-t border-slate-100 pt-4 font-semibold">Emergency contact</h3>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Name" name="emergency_contact_name"><input id="emergency_contact_name" name="emergency_contact_name" defaultValue={s?.emergency_contact_name} className="field" maxLength={120} /></Field>
          <Field label="Phone" name="emergency_contact_phone" error={f?.emergency_contact_phone}><input id="emergency_contact_phone" type="tel" name="emergency_contact_phone" defaultValue={s?.emergency_contact_phone} className="field" maxLength={20} /></Field>
        </div>
        <Button disabled={pending}>{pending ? "Saving…" : student ? "Save changes" : "Add student"}</Button>
      </form>
    </Card>
  );
}
