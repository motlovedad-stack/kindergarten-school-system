import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32

/**
 * Time-sortable unique ID with a readable prefix, e.g. ATT-01JF3K9X2M4Q7RZ8W5. 
 * 10 chars of time (ms) + 10 chars (50 bits) of randomness, ULID-style.
 */
export function newId(prefix: string, now: number = Date.now()): string {
  let time = "";
  let t = now;
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const bytes = randomBytes(10);
  let rand = "";
  for (let i = 0; i < 10; i++) rand += ALPHABET[bytes[i] % 32];
  return `${prefix}-${time}${rand}`;
}

export const ID_PREFIX = {
  user: "USR",
  staff: "STF",
  attendance: "ATT",
  audit: "AUD",
  adminAudit: "ADM",
  student: "STU",
  class: "CLS",
  payroll: "PAY",
  setting: "SET",
  school: "SCH",
  course: "CRS",
  schedule: "SLT",
  session: "LSN",
  enrollment: "ENR",
  invoiceLine: "INL",
} as const;
