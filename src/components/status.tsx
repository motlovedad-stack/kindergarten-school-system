import { Badge } from "./ui";
import type { ApprovalStatus, GpsStatus } from "@/lib/domain/types";
import { GPS_STATUS_LABEL } from "@/lib/domain/geo";

export function GpsBadge({ status, distance }: { status: GpsStatus | ""; distance?: number | null }) {
  if (!status) return <Badge>Manual</Badge>;
  const tone = status === "verified" ? "green" : status === "location_unavailable" ? "red" : "amber";
  return (
    <Badge tone={tone}>
      {GPS_STATUS_LABEL[status]}
      {distance != null ? ` · ${formatDistance(distance)}` : ""}
    </Badge>
  );
}

export function ApprovalBadge({ status }: { status: ApprovalStatus }) {
  const map = { approved: ["green", "Approved"], pending: ["amber", "Pending review"], rejected: ["red", "Rejected"], void: ["slate", "Void (duplicate)"] } as const;
  const [tone, label] = map[status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function formatDistance(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}
