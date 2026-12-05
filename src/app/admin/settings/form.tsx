"use client";

import { useActionState, useRef, useState } from "react";
import { saveSettingsAction } from "@/app/actions/admin";
import { Alert, Button, Card, Field } from "@/components/ui";
import type { SchoolSettings } from "@/lib/domain/types";

export function SettingsForm({ s }: { s: SchoolSettings }) {
  const [state, action, pending] = useActionState(saveSettingsAction, null);
  const lat = useRef<HTMLInputElement>(null);
  const lng = useRef<HTMLInputElement>(null);
  const [locMsg, setLocMsg] = useState("");
  const f = state && !state.ok ? state.fields : undefined;

  function useMyLocation() {
    if (!navigator.geolocation) return setLocMsg("This browser does not support location.");
    setLocMsg("Getting location… stand inside the school for best accuracy.");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (lat.current) lat.current.value = p.coords.latitude.toFixed(6);
        if (lng.current) lng.current.value = p.coords.longitude.toFixed(6);
        setLocMsg(`Filled in (accuracy ±${Math.round(p.coords.accuracy)} m). Remember to save.`);
      },
      () => setLocMsg("Could not get location. You can copy coordinates from Google Maps instead (right-click the school → the numbers at the top)."),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }

  return (
    <form action={action} className="max-w-3xl space-y-6">
      {state && !state.ok && <Alert>{state.error}</Alert>}
      {state?.ok && <Alert tone="green">{state.message}</Alert>}
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">School</h2>
        <Field label="School name" name="school_name" error={f?.school_name}><input id="school_name" name="school_name" defaultValue={s.school_name} className="field" required maxLength={120} /></Field>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="School latitude" name="school_latitude" error={f?.school_latitude}><input ref={lat} id="school_latitude" name="school_latitude" defaultValue={s.school_latitude ?? ""} className="field" inputMode="decimal" placeholder="10.776900" /></Field>
          <Field label="School longitude" name="school_longitude" error={f?.school_longitude}><input ref={lng} id="school_longitude" name="school_longitude" defaultValue={s.school_longitude ?? ""} className="field" inputMode="decimal" placeholder="106.700900" /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" onClick={useMyLocation}>📍 Use my current location</Button>
          {locMsg && <span className="text-sm text-slate-600">{locMsg}</span>}
        </div>
      </Card>
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">GPS verification</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Allowed radius (m)" name="attendance_radius_m" error={f?.attendance_radius_m} hint="e.g. 200"><input id="attendance_radius_m" type="number" name="attendance_radius_m" defaultValue={s.attendance_radius_m} className="field" min={20} max={5000} required /></Field>
          <Field label="Max GPS accuracy (m)" name="gps_accuracy_threshold_m" error={f?.gps_accuracy_threshold_m} hint="Readings less precise than this are flagged."><input id="gps_accuracy_threshold_m" type="number" name="gps_accuracy_threshold_m" defaultValue={s.gps_accuracy_threshold_m} className="field" min={5} max={5000} required /></Field>
          <Field label="Max position age (s)" name="max_position_age_s" error={f?.max_position_age_s} hint="Older cached positions are flagged."><input id="max_position_age_s" type="number" name="max_position_age_s" defaultValue={s.max_position_age_s} className="field" min={10} max={3600} required /></Field>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="auto_approve_verified" defaultChecked={s.auto_approve_verified} className="mt-1 h-4 w-4" />
          <span>Automatically approve shifts where both clock-in and clock-out are GPS-verified. Everything else waits for review.</span>
        </label>
      </Card>
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">Working schedule</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Work start time (Vietnam)" name="work_start_time" hint="Leave empty to turn off late-arrival tracking."><input id="work_start_time" type="time" name="work_start_time" defaultValue={s.work_start_time} className="field" /></Field>
          <Field label="Grace period (minutes)" name="late_grace_minutes" error={f?.late_grace_minutes}><input id="late_grace_minutes" type="number" name="late_grace_minutes" defaultValue={s.late_grace_minutes} className="field" min={0} max={120} required /></Field>
        </div>
      </Card>
      <Card className="space-y-3 p-5">
        <Field label="Reason for change (optional, kept in audit log)" name="reason"><input id="reason" name="reason" className="field" maxLength={500} /></Field>
        <Button disabled={pending}>{pending ? "Saving…" : "Save settings"}</Button>
      </Card>
    </form>
  );
}
