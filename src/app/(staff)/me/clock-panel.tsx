"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { clockAction, type ClockActionData } from "@/app/actions/attendance";
import { Alert, Card, cx } from "@/components/ui";
import { GpsBadge, formatDistance } from "@/components/status";
import { formatMinutes, vnTime } from "@/lib/domain/time";
import type { GpsReading, GpsStatus } from "@/lib/domain/types";

type Phase = "idle" | "confirm_out" | "locating" | "saving";

function readLocation(): Promise<GpsReading> {
  return new Promise((resolve) => {
    const none = (error: string): GpsReading => ({ latitude: null, longitude: null, accuracy: null, positionTimestamp: null, error });
    if (typeof window === "undefined" || !window.isSecureContext) return resolve(none("insecure_context"));
    if (!("geolocation" in navigator)) return resolve(none("unsupported"));
    // One reading only. No watchPosition: we never track location continuously.
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy, positionTimestamp: Math.round(p.timestamp) }),
      (e) => resolve(none(e.code === 1 ? "permission_denied" : e.code === 3 ? "timeout" : "position_unavailable")),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

const LOCATION_HELP: Record<string, string> = {
  permission_denied: "Location permission was denied. Your attendance was still saved and will be reviewed. To allow location next time, enable it for this site in your browser settings.",
  timeout: "Your phone took too long to find your location. Your attendance was saved and will be reviewed.",
  position_unavailable: "Your phone could not determine its location. Your attendance was saved and will be reviewed.",
  insecure_context: "Location needs a secure (https) connection. Your attendance was saved without location.",
  unsupported: "This browser does not support location. Your attendance was saved without location.",
};

export function ClockPanel({
  todayLabel,
  active,
  completedMinutesToday,
  schoolConfigured,
}: {
  todayLabel: string;
  active: { clockIn: string; gpsStatus: GpsStatus | "" } | null;
  completedMinutesToday: number;
  schoolConfigured: boolean;
}) {
  const router = useRouter();
  const [now, setNow] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<(ClockActionData & { locationError?: string }) | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);

  const runningMinutes = active && now ? Math.max(0, Math.floor((now - new Date(active.clockIn).getTime()) / 60000)) : 0;
  const todayTotal = completedMinutesToday + runningMinutes;

  async function submit(kind: "in" | "out") {
    if (busy.current) return; // prevents double taps
    busy.current = true;
    setError(null);
    setResult(null);
    try {
      setPhase("locating");
      const reading = await readLocation();
      setPhase("saving");
      const res = await clockAction(kind, { reading, clientRequestId: crypto.randomUUID() });
      if (res.ok && res.data) {
        setResult({ ...res.data, locationError: reading.error });
        router.refresh();
      } else if (!res.ok) setError(res.error);
    } catch {
      setError("Could not reach the server. Check your internet connection and try again.");
    } finally {
      busy.current = false;
      setPhase("idle");
    }
  }

  const working = !!active;
  const statusText = working ? `Working since ${vnTime(active!.clockIn)}` : completedMinutesToday > 0 ? "Clocked out" : "Not clocked in";

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <div className="bg-gradient-to-br from-brand-600 to-brand-800 px-5 py-5 text-white">
          <p className="text-sm text-brand-100">{todayLabel}</p>
          <p className="mt-1 text-4xl font-bold tabular-nums tracking-tight" suppressHydrationWarning aria-live="off">
            {now ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(now) : "--:--:--"}
          </p>
          <p className="text-xs text-brand-100">Vietnam time</p>
        </div>
        <div className="grid grid-cols-2 divide-x divide-slate-100">
          <div className="px-5 py-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Status</p>
            <p className={cx("mt-1 flex items-center gap-2 font-semibold", working ? "text-emerald-700" : "text-slate-700")}>
              <span className={cx("h-2.5 w-2.5 rounded-full", working ? "animate-pulse bg-emerald-500" : "bg-slate-300")} />
              {statusText}
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Worked today</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{formatMinutes(todayTotal)}</p>
          </div>
        </div>
      </Card>

      {!schoolConfigured && (
        <Alert tone="amber">The school location has not been set up yet, so distance cannot be checked. Your attendance will still be saved.</Alert>
      )}

      {error && <Alert>{error}</Alert>}

      {result && (
        <Card className={cx("p-4", result.gpsStatus === "verified" ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50")} role="status">
          <p className="text-lg font-bold text-slate-900">
            {result.alreadyRecorded ? "Already recorded" : result.kind === "in" ? "Clocked in ✓" : "Clocked out ✓"} at {vnTime(result.timestamp)}
          </p>
          {result.kind === "out" && result.minutes != null && (
            <p className="mt-1 text-sm text-slate-700">Total for this shift: <strong>{formatMinutes(result.minutes)}</strong></p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <GpsBadge status={result.gpsStatus as GpsStatus} />
            {result.distance != null && <span className="text-slate-600">{formatDistance(result.distance)} from school</span>}
          </div>
          {result.locationError && LOCATION_HELP[result.locationError] && (
            <p className="mt-2 text-sm text-amber-900">{LOCATION_HELP[result.locationError]}</p>
          )}
          {result.gpsStatus !== "verified" && !result.locationError && (
            <p className="mt-2 text-sm text-amber-900">Saved. An administrator will review this record{result.reasons.length ? `: ${result.reasons.join("; ")}` : "."}</p>
          )}
        </Card>
      )}

      {phase === "confirm_out" ? (
        <Card className="space-y-3 p-4">
          <p className="font-semibold text-slate-900">Clock out now?</p>
          <p className="text-sm text-slate-500">You have worked {formatMinutes(runningMinutes)} this shift.</p>
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => setPhase("idle")} className="rounded-xl border border-slate-300 bg-white py-4 font-semibold text-slate-700">Cancel</button>
            <button onClick={() => submit("out")} className="rounded-xl bg-rose-600 py-4 font-semibold text-white">Yes, clock out</button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-3">
          <button
            type="button"
            onClick={() => submit("in")}
            disabled={working || phase !== "idle"}
            className="flex h-20 items-center justify-center gap-3 rounded-2xl bg-brand-600 text-xl font-bold text-white shadow-lg shadow-brand-600/25 transition active:scale-[0.98] disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
          >
            {phase === "locating" && !working ? "Getting location…" : phase === "saving" && !working ? "Saving…" : "Clock in"}
          </button>
          <button
            type="button"
            onClick={() => setPhase("confirm_out")}
            disabled={!working || phase !== "idle"}
            className="flex h-20 items-center justify-center gap-3 rounded-2xl bg-rose-600 text-xl font-bold text-white shadow-lg shadow-rose-600/25 transition active:scale-[0.98] disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
          >
            {phase === "locating" && working ? "Getting location…" : phase === "saving" && working ? "Saving…" : "Clock out"}
          </button>
        </div>
      )}

      <p className="text-center text-xs text-slate-500">
        Your location is read once when you tap a button, never in the background.{" "}
        <Link href="/privacy" className="underline">Learn more</Link>
      </p>
    </div>
  );
}
