import type { GpsReading, GpsStatus, SchoolSettings } from "./types";

const EARTH_RADIUS_M = 6_371_000;

/** Great-circle distance in metres (Haversine). */
export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface GpsVerdict {
  status: GpsStatus;
  distance: number | null; // metres, rounded
  reasons: string[];
}

/**
 * Classifies one GPS reading against the school location.
 * Never throws and never rejects: the result is recorded and flagged for admin review.
 * Priority when several problems apply: unavailable > stale > low accuracy > outside radius.
 */
export function evaluateGps(
  reading: GpsReading,
  settings: SchoolSettings,
  serverNowMs: number,
): GpsVerdict {
  const { latitude, longitude, accuracy, positionTimestamp } = reading;
  if (
    latitude == null ||
    longitude == null ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return {
      status: "location_unavailable",
      distance: null,
      reasons: [reading.error ? `Location unavailable (${reading.error})` : "Location unavailable"],
    };
  }

  const reasons: string[] = [];
  let distance: number | null = null;
  if (settings.school_latitude != null && settings.school_longitude != null) {
    distance = Math.round(
      distanceMeters(latitude, longitude, settings.school_latitude, settings.school_longitude),
    );
  } else {
    reasons.push("School location is not configured");
  }

  const stale =
    positionTimestamp != null &&
    Math.abs(serverNowMs - positionTimestamp) > settings.max_position_age_s * 1000;
  const lowAccuracy =
    accuracy == null || !Number.isFinite(accuracy) || accuracy > settings.gps_accuracy_threshold_m;
  const outside = distance == null || distance > settings.attendance_radius_m;

  if (stale) reasons.push("GPS position is old (device may have used a cached location)");
  if (lowAccuracy)
    reasons.push(
      accuracy == null
        ? "GPS accuracy not reported"
        : `GPS accuracy ${Math.round(accuracy)} m is worse than ${settings.gps_accuracy_threshold_m} m`,
    );
  if (distance != null && distance > settings.attendance_radius_m)
    reasons.push(`${distance} m from school (allowed ${settings.attendance_radius_m} m)`);

  let status: GpsStatus = "verified";
  if (stale) status = "stale_position";
  else if (lowAccuracy) status = "low_accuracy";
  else if (outside) status = "outside_radius";

  return { status, distance, reasons };
}

export const GPS_STATUS_LABEL: Record<GpsStatus, string> = {
  verified: "Verified",
  outside_radius: "Outside radius",
  low_accuracy: "Low accuracy",
  stale_position: "Stale position",
  location_unavailable: "No location",
};
