import type { Repositories } from "../repositories/types";
import type { Actor } from "../domain/types";
import { parse, settingsSchema } from "../validation/schemas";
import { assertCan, diff } from "./util";
import { auditAdmin } from "./audit";
import { ValidationError } from "../errors";

export function settingsService(repos: Repositories) {
  return {
    async get(actor: Actor) {
      assertCan(actor, "settings:manage");
      return repos.settings.get();
    },
    async update(actor: Actor, raw: unknown, reason: string) {
      assertCan(actor, "settings:manage");
      const next = parse(settingsSchema, raw);
      if ((next.school_latitude == null) !== (next.school_longitude == null))
        throw new ValidationError("Nhập cả vĩ độ và kinh độ, hoặc để trống cả hai.");
      const current = await repos.settings.get();
      await repos.settings.save(next);
      const d = diff(current, next);
      if (Object.keys(d.new).length)
        await auditAdmin(repos, { entity_type: "settings", entity_id: "school", action: "update", old: d.old, new: d.new, by: actor.user_id, reason });
      return next;
    },
  };
}
