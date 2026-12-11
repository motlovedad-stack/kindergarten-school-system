import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { formatMoney } from "@/lib/domain/locale";
import { Card, PageHeader, Table, LinkButton, Badge, EmptyState, buttonClass } from "@/components/ui";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Học sinh") };
}

function age(dob: string) {
  if (!dob) return "";
  const d = new Date(dob);
  const n = new Date();
  let y = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) y--;
  return `${y}`;
}

export default async function StudentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const actor = await requirePageActor("students:manage");
  const { currency } = await schoolLocale(actor.school_id);
  const sp = await searchParams;
  const svc = services(actor).students;
  const status = sp.status ?? "active";
  const [list, classes] = await Promise.all([svc.list(actor, { q: sp.q, classId: sp.class, status: status === "all" ? undefined : status }), svc.listClasses(actor)]);
  const cls = new Map(classes.map((c) => [c.class_id, c.class_name]));
  return (
    <>
      <PageHeader title={t("Học sinh")} subtitle={t("{n} học sinh", { n: list.length })} actions={<LinkButton href="/admin/students/new">{t("+ Thêm học sinh")}</LinkButton>} />
      <Card className="mb-4 p-4">
        <form method="get" className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <input name="q" defaultValue={sp.q} placeholder={t("Tìm tên, phụ huynh, SĐT…")} className="field col-span-2" />
          <select name="class" defaultValue={sp.class ?? ""} className="field">
            <option value="">{t("Tất cả lớp")}</option>
            {classes.map((c) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
          </select>
          <select name="status" defaultValue={status} className="field">
            <option value="active">{t("Đang học")}</option><option value="paused">{t("Tạm nghỉ")}</option><option value="inactive">{t("Đã nghỉ")}</option><option value="all">{t("Tất cả")}</option>
          </select>
          <button className={buttonClass("secondary")}>{t("Tìm")}</button>
        </form>
      </Card>
      <Card>
        {list.length === 0 ? <EmptyState>{t("Không có học sinh nào.")}</EmptyState> : (
          <Table>
            <thead><tr><th>{t("Họ tên")}</th><th>{t("Tuổi")}</th><th>{t("Lớp")}</th><th>{t("Phụ huynh")}</th><th>{t("SĐT phụ huynh")}</th><th>{t("Học phí")}</th><th>{t("Trạng thái")}</th><th></th></tr></thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.student_id}>
                  <td><p className="font-medium">{s.full_name}</p><p className="text-xs text-slate-500">{s.student_id}</p></td>
                  <td>{age(s.date_of_birth)}</td>
                  <td>{cls.get(s.class_id) ?? "–"}</td>
                  <td>{s.parent_name}</td>
                  <td className="whitespace-nowrap">{s.parent_phone && <a href={`tel:${s.parent_phone.replace(/\s/g, "")}`} className="text-brand-700">{s.parent_phone}</a>}</td>
                  <td className="whitespace-nowrap tabular-nums">{s.custom_tuition_fee != null ? <span title={t("Học phí riêng")}>{formatMoney(s.custom_tuition_fee, currency)} *</span> : <span className="text-slate-400">{t("Theo lớp")}</span>}</td>
                  <td>{s.status === "active" ? <Badge tone="green">{t("Đang học")}</Badge> : s.status === "paused" ? <Badge tone="amber">{t("Tạm nghỉ")}</Badge> : <Badge>{t("Đã nghỉ")}</Badge>}</td>
                  <td className="text-right"><Link href={`/admin/students/${s.student_id}`} className="font-medium text-brand-700">{t("Sửa")}</Link></td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
