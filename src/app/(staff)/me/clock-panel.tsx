"use client";

import { useT } from "@/components/i18n";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { clockAction, type ClockActionData } from "@/app/actions/attendance";
import { Alert, Card, cx } from "@/components/ui";
import { GpsBadge, formatDistance } from "@/components/status";
import { formatMinutes, schoolClock, schoolTime } from "@/lib/domain/time";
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
  permission_denied: "Bạn đã từ chối quyền vị trí. Chấm công vẫn được lưu và sẽ được duyệt. Để cho phép lần sau, hãy bật vị trí cho trang này trong cài đặt trình duyệt.",
  timeout: "Điện thoại tìm vị trí quá lâu. Chấm công đã được lưu và sẽ được duyệt.",
  position_unavailable: "Điện thoại không xác định được vị trí. Chấm công đã được lưu và sẽ được duyệt.",
  insecure_context: "Định vị cần kết nối bảo mật (https). Chấm công đã được lưu không kèm vị trí.",
  unsupported: "Trình duyệt không hỗ trợ định vị. Chấm công đã được lưu không kèm vị trí.",
};

export function ClockPanel({
  todayLabel,
  active,
  completedMinutesToday,
  schoolConfigured,
  timeZone,
}: {
  todayLabel: string;
  active: { clockIn: string; gpsStatus: GpsStatus | "" } | null;
  completedMinutesToday: number;
  schoolConfigured: boolean;
  /** The center's IANA time zone, so the clock shows the center's time whatever the phone is set to. */
  timeZone: string;
}) {
  const t = useT();
  const router = useRouter();
  const [now, setNow] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<(ClockActionData & { locationError?: string }) | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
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
      setError(t("Không kết nối được máy chủ. Kiểm tra mạng và thử lại."));
    } finally {
      busy.current = false;
      setPhase("idle");
    }
  }

  const working = !!active;
  const statusText = working ? t("Đang làm từ {time}", { time: schoolTime(active!.clockIn, timeZone) }) : completedMinutesToday > 0 ? t("Đã về") : t("Chưa chấm công");

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <div className="bg-gradient-to-br from-brand-600 to-brand-800 px-5 py-5 text-white">
          <p className="text-sm text-brand-100">{todayLabel}</p>
          <p className="mt-1 text-4xl font-bold tabular-nums tracking-tight" suppressHydrationWarning aria-live="off">
            {now ? schoolClock(now, timeZone) : "--:--:--"}
          </p>
          <p className="text-xs text-brand-100">{t("Giờ của trường")}</p>
        </div>
        <div className="grid grid-cols-2 divide-x divide-slate-100">
          <div className="px-5 py-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("Trạng thái")}</p>
            <p className={cx("mt-1 flex items-center gap-2 font-semibold", working ? "text-emerald-700" : "text-slate-700")}>
              <span className={cx("h-2.5 w-2.5 rounded-full", working ? "animate-pulse bg-emerald-500" : "bg-slate-300")} />
              {statusText}
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t("Đã làm hôm nay")}</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{formatMinutes(todayTotal)}</p>
          </div>
        </div>
      </Card>

      {!schoolConfigured && (
        <Alert tone="amber">{t("Trường chưa cài đặt vị trí nên chưa kiểm tra được khoảng cách. Chấm công vẫn được lưu.")}</Alert>
      )}

      {error && <Alert>{error}</Alert>}

      {result && (
        <Card className={cx("p-4", result.gpsStatus === "verified" ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50")} role="status">
          <p className="text-lg font-bold text-slate-900">
            {result.alreadyRecorded ? t("Đã ghi nhận trước đó") : result.kind === "in" ? t("Đã chấm công vào ✓") : t("Đã chấm công ra ✓")} lúc {schoolTime(result.timestamp, timeZone)}
          </p>
          {result.kind === "out" && result.minutes != null && (
            <p className="mt-1 text-sm text-slate-700">{t("Tổng ca này:")} <strong>{formatMinutes(result.minutes)}</strong></p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <GpsBadge status={result.gpsStatus as GpsStatus} />
            {result.distance != null && <span className="text-slate-600">{t("{d} từ trường", { d: formatDistance(result.distance) })}</span>}
          </div>
          {result.locationError && LOCATION_HELP[result.locationError] && (
            <p className="mt-2 text-sm text-amber-900">{t(LOCATION_HELP[result.locationError])}</p>
          )}
          {result.gpsStatus !== "verified" && !result.locationError && (
            <p className="mt-2 text-sm text-amber-900">{t("Đã lưu. Quản trị viên sẽ duyệt bản ghi này")}{result.reasons.length ? `: ${result.reasons.map((x) => t(x)).join("; ")}` : "."}</p>
          )}
        </Card>
      )}

      {phase === "confirm_out" ? (
        <Card className="space-y-3 p-4">
          <p className="font-semibold text-slate-900">{t("Chấm công ra ngay?")}</p>
          <p className="text-sm text-slate-500">{t("Ca này bạn đã làm {d}.", { d: formatMinutes(runningMinutes) })}</p>
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => setPhase("idle")} className="rounded-xl border border-slate-300 bg-white py-4 font-semibold text-slate-700">{t("Hủy")}</button>
            <button onClick={() => submit("out")} className="rounded-xl bg-rose-600 py-4 font-semibold text-white">{t("Đồng ý, chấm công ra")}</button>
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
            {phase === "locating" && !working ? t("Đang lấy vị trí…") : phase === "saving" && !working ? t("Đang lưu…") : t("Chấm công vào")}
          </button>
          <button
            type="button"
            onClick={() => setPhase("confirm_out")}
            disabled={!working || phase !== "idle"}
            className="flex h-20 items-center justify-center gap-3 rounded-2xl bg-rose-600 text-xl font-bold text-white shadow-lg shadow-rose-600/25 transition active:scale-[0.98] disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
          >
            {phase === "locating" && working ? t("Đang lấy vị trí…") : phase === "saving" && working ? t("Đang lưu…") : t("Chấm công ra")}
          </button>
        </div>
      )}

      <p className="text-center text-xs text-slate-500">
        {t("Vị trí chỉ được đọc một lần khi bạn bấm nút, không bao giờ chạy nền.")}{" "}
        <Link href="/privacy" className="underline">{t("Tìm hiểu thêm")}</Link>
      </p>
    </div>
  );
}
