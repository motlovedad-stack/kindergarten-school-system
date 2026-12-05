/**
 * Creates the first principal account (run once after setting up Sheets and Supabase).
 *   npm run create:principal -- --name "Full Name" --username principal --email you@school.vn
 * You will be asked for a password; it goes straight to the auth provider and is never stored in Sheets.
 */
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { getRepos } from "../src/lib/repositories";
import { getAuthProvider } from "../src/lib/auth";
import { newId, ID_PREFIX } from "../src/lib/domain/ids";
import { parse, passwordSchema, usernameSchema } from "../src/lib/validation/schemas";
import { auditAdmin } from "../src/lib/services/audit";
import type { Staff, User } from "../src/lib/domain/types";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const name = arg("name");
  const username = parse(usernameSchema, arg("username") ?? "");
  const email = (arg("email") ?? "").trim().toLowerCase();
  if (!name || !email.includes("@")) throw new Error('Usage: --name "Full Name" --username principal --email you@school.vn');

  const rl = createInterface({ input: stdin, output: stdout });
  const pw = parse(passwordSchema, await rl.question("Password for the principal (min 8, letters + numbers): "));
  rl.close();

  const repos = getRepos();
  if (await repos.users.findByUsername(username)) throw new Error("That username already exists.");
  if (await repos.users.findByEmail(email)) throw new Error("That e-mail already exists.");

  const authId = await getAuthProvider().adminCreateUser(email, pw);
  const ts = new Date().toISOString();
  const staff: Staff = { staff_id: newId(ID_PREFIX.staff), full_name: name, email, username, phone: "", job_title: "Principal", role: "principal", employment_status: "active", hourly_rate: 0, start_date: "", profile_picture_url: "", created_at: ts, updated_at: ts };
  const user: User = { user_id: newId(ID_PREFIX.user), auth_user_id: authId, email, username, role: "principal", staff_id: staff.staff_id, account_status: "active", must_change_password: false, created_at: ts, updated_at: ts, last_login_at: "" };
  await repos.staff.create(staff);
  await repos.users.create(user);
  await auditAdmin(repos, { entity_type: "staff", entity_id: staff.staff_id, action: "bootstrap_principal", old: null, new: { username, role: "principal" }, by: "system" });
  console.log(`Principal created: ${username} (${staff.staff_id}). You can now sign in.`);
}

main().catch((e) => {
  console.error("Failed:", e?.message ?? e);
  process.exit(1);
});
