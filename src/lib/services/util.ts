import type { Actor } from "../domain/types";
import { can, type Permission } from "../domain/permissions";
import { AuthorizationError } from "../errors";

export function assertCan(actor: Actor | null | undefined, permission: Permission): asserts actor is Actor {
  if (!actor || !can(actor.role, permission)) throw new AuthorizationError();
}

/** Returns only the fields that changed, for compact audit entries. */
export function diff<T extends object>(before: T, after: T): { old: Partial<T>; new: Partial<T> } {
  const o: Partial<T> = {};
  const n: Partial<T> = {};
  for (const k of Object.keys(after) as (keyof T)[]) {
    if (k === "updated_at") continue;
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      o[k] = before[k];
      n[k] = after[k];
    }
  }
  return { old: o, new: n };
}

/** Per-key in-process lock (serialises clock in/out for one staff member within an instance). */
const chains = new Map<string, Promise<unknown>>();
export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(key) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => undefined);
  chains.set(key, tail);
  tail.then(() => {
    if (chains.get(key) === tail) chains.delete(key);
  });
  return run;
}
