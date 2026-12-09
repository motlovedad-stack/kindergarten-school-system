import type { TableDriver } from "./driver";
import { NotFoundError } from "./driver";
import { decodeRow, encodeRow, SCHOOLS_TABLE, TABLES } from "./schema";
import { createRepositories } from "./table-repos";
import { DEFAULT_SCHOOL_ID, rowSchool, ScopedDriver } from "./scoped-driver";
import type { Repositories } from "./types";
import type { School, User } from "../domain/types";

/** One login's account at one school (a row of public.users). */
export interface Membership {
  user: User;
  school_id: string;
}

/**
 * The only way to reach data across schools, and only for what must happen outside one school:
 * finding which schools a login belongs to, and the owner console's list of schools.
 * Everything else goes through `reposFor(schoolId)`.
 */
export interface Directory {
  readonly multiSchool: boolean;
  memberships(match: (u: User) => boolean): Promise<Membership[]>;
  reposFor(schoolId: string): Repositories;
  /** Every school on this deployment. In single-school mode: just School #1. */
  schools(opts?: { fresh?: boolean }): Promise<School[]>;
  /** Owner console only. Refused in single-school mode. */
  createSchool(school: School): Promise<void>;
  updateSchool(schoolId: string, patch: Partial<Pick<School, "name" | "status">>): Promise<School>;
}

/** School #1 as it looks when there is no schools list (single-school mode). */
async function schoolOne(repos: Repositories): Promise<School> {
  const { school_name } = await repos.settings.get();
  return { school_id: DEFAULT_SCHOOL_ID, name: school_name, code: "school-1", status: "active", created_at: "", updated_at: "" };
}

const SINGLE_SCHOOL_ERROR = "Adding or changing schools needs MULTI_SCHOOL=true";

export function createDirectory(driver: TableDriver, multiSchool: boolean): Directory {
  // Single-school mode still only sees School #1's rows, so turning the switch off after other schools were
  // added never mixes their data in (rows saved without a school count as School #1).
  const root = createRepositories(new ScopedDriver(driver, DEFAULT_SCHOOL_ID));
  const bySchool = new Map<string, Repositories>();
  return {
    multiSchool,
    async memberships(match) {
      const rows = await driver.readAll(TABLES.users, { fresh: true });
      return rows
        .map((r) => ({ user: decodeRow<User>(TABLES.users, r), school_id: rowSchool(r) }))
        .filter((m) => (multiSchool || m.school_id === DEFAULT_SCHOOL_ID) && match(m.user))
        .sort((a, b) => a.school_id.localeCompare(b.school_id));
    },
    reposFor(schoolId) {
      if (!multiSchool) return root;
      let repos = bySchool.get(schoolId);
      if (!repos) {
        repos = createRepositories(new ScopedDriver(driver, schoolId));
        bySchool.set(schoolId, repos);
      }
      return repos;
    },
    async schools(opts) {
      if (!multiSchool) return [await schoolOne(root)];
      const rows = await driver.readAll(SCHOOLS_TABLE, { fresh: opts?.fresh });
      const list = rows.map((r) => decodeRow<School>(SCHOOLS_TABLE, r));
      // School #1 always exists (the Supabase migration inserts it); a local demo database may not list it.
      if (!list.some((s) => s.school_id === DEFAULT_SCHOOL_ID)) list.push(await schoolOne(this.reposFor(DEFAULT_SCHOOL_ID)));
      return list.sort((a, b) => a.school_id.localeCompare(b.school_id, "en", { numeric: true }));
    },
    async createSchool(school) {
      if (!multiSchool) throw new Error(SINGLE_SCHOOL_ERROR);
      await driver.append(SCHOOLS_TABLE, [encodeRow(SCHOOLS_TABLE, { ...school })]);
    },
    async updateSchool(schoolId, patch) {
      if (!multiSchool) throw new Error(SINGLE_SCHOOL_ERROR);
      const current = (await this.schools({ fresh: true })).find((s) => s.school_id === schoolId);
      if (!current) throw new NotFoundError(`trường ${schoolId}`);
      const next: School = { ...current, ...patch, updated_at: new Date().toISOString() };
      await driver.updateById(SCHOOLS_TABLE, schoolId, encodeRow(SCHOOLS_TABLE, { ...next }));
      return next;
    },
  };
}

/** For services and tests that work on a single school's repositories. */
export function singleSchoolDirectory(repos: Repositories): Directory {
  return {
    multiSchool: false,
    async memberships(match) {
      return (await repos.users.list({ fresh: true }))
        .filter(match)
        .map((user) => ({ user, school_id: DEFAULT_SCHOOL_ID }));
    },
    reposFor: () => repos,
    schools: async () => [await schoolOne(repos)],
    createSchool: async () => {
      throw new Error(SINGLE_SCHOOL_ERROR);
    },
    updateSchool: async () => {
      throw new Error(SINGLE_SCHOOL_ERROR);
    },
  };
}
