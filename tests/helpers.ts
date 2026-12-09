import { MemoryDriver } from "@/lib/repositories/memory/memory-driver";
import { createRepositories } from "@/lib/repositories/table-repos";
import type { AuthProvider } from "@/lib/auth/types";
import type { Actor, Role, Staff, User } from "@/lib/domain/types";
import { DEFAULT_SETTINGS } from "@/lib/domain/types";

export function makeRepos() {
  return createRepositories(new MemoryDriver());
}

/** In-memory fake of the auth provider. */
export class FakeAuth implements AuthProvider {
  accounts = new Map<string, { email: string; password: string; disabled: boolean }>();
  current: string | null = null;
  resetTokens = new Map<string, string>();
  private n = 0;
  async signIn(email: string, password: string) {
    for (const [id, a] of this.accounts)
      if (a.email === email && a.password === password && !a.disabled) {
        this.current = id;
        return { ok: true as const, authUserId: id };
      }
    return { ok: false as const };
  }
  async signOut() { this.current = null; }
  async getSession() { return this.current ? { authUserId: this.current, signedInAt: Date.now() / 1000 } : null; }
  async verifyPassword(email: string, password: string) {
    return [...this.accounts.values()].some((a) => a.email === email && a.password === password);
  }
  async updatePassword(id: string, pw: string) { this.accounts.get(id)!.password = pw; }
  async adminCreateUser(email: string, password: string) {
    if ([...this.accounts.values()].some((a) => a.email === email)) throw new Error("User already registered");
    const id = `auth-${++this.n}`;
    this.accounts.set(id, { email, password, disabled: false });
    return id;
  }
  async adminUpdateEmail(id: string, email: string) { this.accounts.get(id)!.email = email; }
  async adminSetDisabled(id: string, d: boolean) { const a = this.accounts.get(id); if (a) a.disabled = d; }
  async sendPasswordReset(email: string) {
    for (const [id, a] of this.accounts) if (a.email === email) this.resetTokens.set(`tok-${id}`, id);
  }
  async completePasswordReset(token: string, pw: string) {
    const id = this.resetTokens.get(token);
    if (!id) return null;
    this.resetTokens.delete(token);
    this.accounts.get(id)!.password = pw;
    return id;
  }
  async ping() {}
}

let seq = 0;
export async function addStaff(
  repos: ReturnType<typeof makeRepos>,
  role: Role,
  over: Partial<Staff> = {},
): Promise<Actor> {
  seq++;
  const staff: Staff = {
    staff_id: `STF-${seq}`,
    full_name: `Person ${seq}`,
    email: `p${seq}@school.test`,
    username: `user${seq}`,
    phone: "",
    job_title: role,
    role,
    employment_status: "active",
    hourly_rate: 100000,
    start_date: "2026-01-01",
    profile_picture_url: "",
    created_at: "",
    updated_at: "",
    ...over,
  };
  const user: User = {
    user_id: `USR-${seq}`,
    auth_user_id: `auth-x-${seq}`,
    email: staff.email,
    username: staff.username,
    role,
    staff_id: staff.staff_id,
    account_status: "active",
    must_change_password: false,
    created_at: "",
    updated_at: "",
    last_login_at: "",
  };
  await repos.staff.create(staff);
  await repos.users.create(user);
  return { school_id: "SCH-1", user_id: user.user_id, staff_id: staff.staff_id, role, email: staff.email, username: staff.username, full_name: staff.full_name };
}

export const SCHOOL = { lat: 10.7769, lng: 106.7009 }; // central Ho Chi Minh City

export async function configureSchool(repos: ReturnType<typeof makeRepos>) {
  await repos.settings.save({ ...DEFAULT_SETTINGS, school_latitude: SCHOOL.lat, school_longitude: SCHOOL.lng });
}

export const atSchool = (now: Date) => ({ latitude: SCHOOL.lat + 0.0003, longitude: SCHOOL.lng, accuracy: 15, positionTimestamp: now.getTime() });
export const farAway = (now: Date) => ({ latitude: SCHOOL.lat + 0.05, longitude: SCHOOL.lng, accuracy: 15, positionTimestamp: now.getTime() });
