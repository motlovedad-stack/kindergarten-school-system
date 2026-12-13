import type { Repositories } from "../repositories/types";
import type { Actor } from "../domain/types";
import { parse, settingsSchema } from "../validation/schemas";
import { assertCan, diff } from "./util";
import { auditAdmin } from "./audit";
import { ValidationError } from "../errors";
import type { SchoolLocale } from "../domain/locale";

/** The audit log keeps "changed" for the QR picture, not the whole image. */
function forAudit<T extends { payment_qr_image?: string }>(v: T): T {
  return "payment_qr_image" in v ? { ...v, payment_qr_image: v.payment_qr_image ? "(image)" : "" } : v;
}

export function settingsService(repos: Repositories) {
  return {
    async get(actor: Actor) {
      assertCan(actor, "settings:manage");
      return repos.settings.get();
    },
    /** Country, time zone and currency. Every signed-in person may read these: screens need them to show dates and money. */
    async locale(): Promise<SchoolLocale> {
      const s = await repos.settings.get();
      return { country: s.country, timeZone: s.time_zone, currency: s.currency };
    },
    async update(actor: Actor, raw: unknown, reason: string) {
      assertCan(actor, "settings:manage");
      const current = await repos.settings.get();
      // A form or script that leaves out the country and payment fields keeps what the center already has.
      const kept = {
        country: current.country, time_zone: current.time_zone, currency: current.currency,
        payment_method: current.payment_method, payment_qr_image: current.payment_qr_image, payment_instructions: current.payment_instructions,
        courses_enabled: current.courses_enabled, unexcused_uses_session: current.unexcused_uses_session,
      };
      const next = parse(settingsSchema, { ...kept, ...(raw && typeof raw === "object" ? raw : {}) });
      if ((next.school_latitude == null) !== (next.school_longitude == null))
        throw new ValidationError("Nhập cả vĩ độ và kinh độ, hoặc để trống cả hai.");
      await repos.settings.save(next);
      const d = diff(current, next);
      if (Object.keys(d.new).length)
        await auditAdmin(repos, { entity_type: "settings", entity_id: "school", action: "update", old: forAudit(d.old), new: forAudit(d.new), by: actor.user_id, reason });
      return next;
    },
    /** Switches courses, timetable and enrollments on or off for this school (docs/COURSES.md). */
    async setCoursesEnabled(actor: Actor, on: boolean, reason = "") {
      assertCan(actor, "settings:manage");
      const current = await repos.settings.get();
      if (current.courses_enabled === on) return current;
      const next = { ...current, courses_enabled: on };
      await repos.settings.save(next);
      await auditAdmin(repos, { entity_type: "settings", entity_id: "school", action: "update", old: { courses_enabled: current.courses_enabled }, new: { courses_enabled: on }, by: actor.user_id, reason });
      return next;
    },
    /** Courses: whether an unexcused absence uses up a lesson of a package or a per-lesson fee. */
    async setUnexcusedUsesSession(actor: Actor, on: boolean) {
      assertCan(actor, "settings:manage");
      const current = await repos.settings.get();
      if (current.unexcused_uses_session === on) return current;
      const next = { ...current, unexcused_uses_session: on };
      await repos.settings.save(next);
      await auditAdmin(repos, { entity_type: "settings", entity_id: "school", action: "update", old: { unexcused_uses_session: current.unexcused_uses_session }, new: { unexcused_uses_session: on }, by: actor.user_id });
      return next;
    },
  };
}
