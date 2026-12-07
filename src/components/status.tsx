"use client";

import { useT } from "./i18n";
import { Badge } from "./ui";
import type { ApprovalStatus, GpsStatus } from "@/lib/domain/types";
import { GPS_STATUS_LABEL } from "@/lib/domain/geo";

export function GpsBadge({ status, distance }: { status: GpsStatus | ""; distance?: number | null }) {
  const t = useT();
  if (!status) return <Badge>{t("Thủ công")}</Badge>;
  const tone = status === "verified" ? "green" : status === "location_unavailable" ? "red" : "amber";
  return (
    <Badge tone={tone}>
      {t(GPS_STATUS_LABEL[status])}
      {distance != null ? ` · ${formatDistance(distance)}` : ""}
    </Badge>
  );
}

export function ApprovalBadge({ status }: { status: ApprovalStatus }) {
  const t = useT();
  const map = { approved: ["green", t("Đã duyệt")], pending: ["amber", t("Chờ duyệt")], rejected: ["red", t("Từ chối")], void: ["slate", t("Hủy (trùng)")] } as const;
  const [tone, label] = map[status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function formatDistance(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}
