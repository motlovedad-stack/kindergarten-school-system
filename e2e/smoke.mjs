// Browser smoke test against a running demo server (npm run dev with a fresh .data/).
// Requires Playwright: npm i -D playwright && npx playwright install chromium
import { chromium } from "playwright";
const BASE = "http://localhost:3000";
const out = process.env.SHOTS_DIR ?? "e2e/screenshots";
const browser = await chromium.launch({ headless: true });
const errors = [];
async function ctx(opts = {}) {
  const c = await browser.newContext({ ...opts });
  return c;
}
function watch(page, tag) {
  page.on("pageerror", (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${tag} console: ${m.text()}`); });
}
async function login(page, id, pw = "Demo12345") {
  await page.goto(`${BASE}/login`);
  await page.fill("#identifier", id);
  await page.fill("#password", pw);
  await page.click("button[type=submit]");
  await page.waitForLoadState("networkidle");
}

// --- Teacher on a phone, at school ---
const phone = await ctx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, geolocation: { latitude: 10.7771, longitude: 106.7010, accuracy: 12 }, permissions: ["geolocation"] });
const t = await phone.newPage(); watch(t, "teacher");
await login(t, "wrong", "nope");
console.log("bad login msg:", await t.locator("div.border-rose-200[role=alert]").innerText());
await login(t, "lan");
console.log("teacher url:", t.url());
await t.screenshot({ path: `${out}/01-teacher-before.png`, fullPage: true });
await t.click("text=Clock in");
await t.waitForSelector("text=Clocked in ✓", { timeout: 20000 });
await t.screenshot({ path: `${out}/02-teacher-clocked-in.png`, fullPage: true });
console.log("after clock-in:", (await t.locator("[role=status]").first().innerText()).replace(/\n/g, " | "));
// teacher can't open admin
await t.goto(`${BASE}/admin`); console.log("teacher /admin ->", t.url());
await t.goto(`${BASE}/me`);
await t.click("button:has-text('Clock out')");
await t.click("text=Yes, clock out");
await t.waitForSelector("text=Clocked out ✓", { timeout: 20000 });
console.log("after clock-out:", (await t.locator("[role=status]").first().innerText()).replace(/\n/g, " | "));
await t.screenshot({ path: `${out}/03-teacher-clocked-out.png`, fullPage: true });

// --- Another teacher far away, permission denied ---
const phone2 = await ctx({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const t2 = await phone2.newPage(); watch(t2, "teacher2");
await login(t2, "minhanh@demo.school");
await t2.click("text=Clock in");
await t2.waitForSelector("text=Clocked in ✓", { timeout: 30000 });
console.log("denied clock-in:", (await t2.locator("[role=status]").first().innerText()).replace(/\n/g, " | "));

// --- Admin desktop ---
const desk = await ctx({ viewport: { width: 1400, height: 900 } });
const a = await desk.newPage(); watch(a, "admin");
await login(a, "admin");
console.log("admin url:", a.url());
await a.screenshot({ path: `${out}/04-admin-overview.png`, fullPage: true });
await a.goto(`${BASE}/admin/attendance?gps=flagged&approval=pending&status=completed`);
await a.screenshot({ path: `${out}/05-admin-attendance.png`, fullPage: true });
const firstOpen = a.locator("a:has-text('Open')").first();
await firstOpen.click();
await a.waitForLoadState("networkidle");
await a.fill("input[name=reason][placeholder^='Note']", "Confirmed she was on a school trip");
await a.click("button:has-text('Approve')");
await a.waitForSelector("text=Attendance approved.", { timeout: 10000 });
await a.screenshot({ path: `${out}/06-admin-detail.png`, fullPage: true });
// correction
await a.goto(`${BASE}/admin/attendance?status=missing_clock_out`);
await a.locator("a:has-text('Open')").first().click();
await a.waitForLoadState("networkidle");
await a.fill("#clock_out", "16:00");
await a.fill("#reason", "Forgot to clock out; confirmed with teacher");
await a.click("button:has-text('Save correction')");
await a.waitForSelector("text=Correction saved", { timeout: 10000 });
console.log("audit entries:", await a.locator("ol li").count());
// staff create
await a.goto(`${BASE}/admin/staff/new`);
await a.fill("#full_name", "Đặng Thu Trang");
await a.fill("#username", "trang");
await a.fill("#hourly_rate", "130000");
await a.fill("#initial_password", "Welcome123");
await a.click("button:has-text('Create staff member')");
await a.waitForSelector("text=login account created", { timeout: 10000 });
console.log("staff created");
await a.goto(`${BASE}/admin/payroll`);
await a.screenshot({ path: `${out}/07-payroll.png`, fullPage: true });
await a.click("button:has-text('Save payroll summary')");
await a.waitForSelector("text=Payroll summary saved", { timeout: 10000 });
await a.goto(`${BASE}/admin/students`);
await a.screenshot({ path: `${out}/08-students.png`, fullPage: true });
await a.goto(`${BASE}/admin/settings`);
await a.screenshot({ path: `${out}/09-settings.png`, fullPage: true });
const resp = await a.request.get(`${BASE}/api/attendance/export?format=csv`);
console.log("csv:", resp.status(), (await resp.text()).split("\n").length, "lines");
const x = await a.request.get(`${BASE}/api/attendance/export?format=xlsx`);
console.log("xlsx:", x.status(), x.headers()["content-type"]);
// teacher export blocked
const te = await t.request.get(`${BASE}/api/attendance/export?format=csv`);
console.log("teacher export:", te.status());

// new staff first login must change password
const p3 = await (await ctx({ viewport: { width: 390, height: 844 } })).newPage(); watch(p3, "new");
await login(p3, "trang", "Welcome123");
console.log("new staff url:", p3.url());
await p3.fill("#current", "Welcome123"); await p3.fill("#password", "MyOwnPass9"); await p3.fill("#confirm", "MyOwnPass9");
await p3.click("button:has-text('Change password')");
await p3.waitForURL(/\/me$/, { timeout: 15000 });
console.log("after change:", p3.url());
await a.goto(`${BASE}/admin/attendance`);
await a.screenshot({ path: `${out}/10-attendance-all.png` });

const real = errors.filter((e) => !e.includes("caret-color")); console.log("ERRORS:", real.length ? real : "none");
await browser.close();
