import type { TableDriver } from "./driver";
import { decodeRow, TABLES } from "./schema";
import { createRepositories } from "./table-repos";
import { DEFAULT_SCHOOL_ID, rowSchool, ScopedDriver } from "./scoped-driver";
import type { Repositories } from "./types";
import type { User } from "../domain/types";

/** One login's account at one school (a row of public.users). */
export interface Membership {
  user: User;
  school_id: string;
}

/**
 * The only way to reach data across schools, and only for what must happen before a school is known:
 * finding which schools a login belongs to. Everything else goes through `reposFor(schoolId)`.
 */
export interface Directory {
  readonly multiSchool: boolean;
  memberships(match: (u: User) => boolean): Promise<Membership[]>;
  reposFor(schoolId: string): Repositories;
}

export function createDirectory(driver: TableDriver, multiSchool: boolean): Directory {
  const root = createRepositories(driver);
  const bySchool = new Map<string, Repositories>();
  return {
    multiSchool,
    async memberships(match) {
      const rows = await driver.readAll(TABLES.users, { fresh: true });
      return rows
        .map((r) => ({ user: decodeRow<User>(TABLES.users, r), school_id: multiSchool ? rowSchool(r) : DEFAULT_SCHOOL_ID }))
        .filter((m) => match(m.user))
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
  };
}
