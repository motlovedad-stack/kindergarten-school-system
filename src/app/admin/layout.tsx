import { getT } from "@/lib/i18n/server";
import { getSessionState, isPlatformOwner, requirePageActor, services } from "@/lib/session";
import { AdminNav, type NavItem } from "./nav";
import { ROLE_LABEL, can, type Permission } from "@/lib/domain/permissions";

// courses: shown only when the school has courses switched on (Settings).
const MENU: (NavItem & { perm: Permission; courses?: boolean })[] = [
  { href: "/admin", label: "Tổng quan", icon: "🏠", perm: "billing:manage" },
  { href: "/admin/student-attendance", label: "Điểm danh học sinh", icon: "✅", perm: "student_attendance:take" },
  { href: "/admin/billing", label: "Học phí & Công nợ", icon: "💵", perm: "billing:manage" },
  { href: "/admin/students", label: "Học sinh", icon: "🧒", perm: "students:manage" },
  { href: "/admin/classes", label: "Lớp học", icon: "🏫", perm: "students:manage" },
  { href: "/admin/timetable", label: "Thời khóa biểu", icon: "🗓️", perm: "lessons:teach", courses: true },
  { href: "/admin/courses", label: "Khóa học", icon: "📚", perm: "courses:manage", courses: true },
  { href: "", label: "Nhân sự", icon: "", perm: "staff:manage", divider: true },
  { href: "/admin/staff", label: "Nhân sự", icon: "👩‍🏫", perm: "staff:manage" },
  { href: "/admin/attendance", label: "Chấm công NV", icon: "🕘", perm: "attendance:manage" },
  { href: "/admin/hours-payroll", label: "Giờ công & Lương", icon: "💰", perm: "payroll:view" },
  { href: "/admin/settings", label: "Cài đặt", icon: "⚙️", perm: "settings:manage" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageActor("student_attendance:take");
  const t = await getT();
  const s = await getSessionState();
  const schoolCount = s.status === "ok" ? s.schools.length : 1;
  const coursesOn = await services(actor).courses.enabled().catch(() => false);
  const links: NavItem[] = MENU.filter((m) => can(actor.role, m.perm) && (!m.courses || coursesOn)).map((m) => ({ href: m.href, label: m.label, icon: m.icon, divider: m.divider }));
  return (
    <div className="min-h-dvh lg:flex">
      <AdminNav name={actor.full_name} role={t(ROLE_LABEL[actor.role])} links={links} school={actor.school_name ?? ""} canSwitch={schoolCount > 1} owner={isPlatformOwner(actor)} />
      <main className="min-w-0 flex-1 px-4 py-6 lg:px-8">{children}</main>
    </div>
  );
}
