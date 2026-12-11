import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { requirePageActor, schoolLocale, services } from "@/lib/session";
import { Card, PageHeader, Table, LinkButton, Badge, EmptyState } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/domain/permissions";
import { formatMoney } from "@/lib/domain/locale";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Nhân sự") };
}

export default async function StaffPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const t = await getT();
  const actor = await requirePageActor("staff:manage");
  const { currency } = await schoolLocale(actor.school_id);
  const sp = await searchParams;
  const showInactive = sp.show === "all";
  const list = (await services(actor).staff.list(actor)).filter((s) => showInactive || s.employment_status === "active");
  return (
    <>
      <PageHeader
        title={t("Nhân sự")}
        subtitle={`${list.length} ${showInactive ? t("người") : t("đang làm")}`}
        actions={
          <>
            <Link href={showInactive ? "/admin/staff" : "/admin/staff?show=all"} className="self-center text-sm font-medium text-brand-700">{showInactive ? t("Ẩn người đã nghỉ") : t("Hiện người đã nghỉ")}</Link>
            <LinkButton href="/admin/staff/new">{t("+ Thêm nhân sự")}</LinkButton>
          </>
        }
      />
      <Card>
        {list.length === 0 ? <EmptyState>{t("Chưa có nhân sự.")}</EmptyState> : (
          <Table>
            <thead><tr><th>{t("Họ tên")}</th><th>{t("Tên đăng nhập")}</th><th>{t("Chức vụ")}</th><th>{t("Vai trò")}</th><th>{t("Lương/giờ")}</th><th>{t("Trạng thái")}</th><th></th></tr></thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.staff_id}>
                  <td><p className="font-medium">{s.full_name}</p><p className="text-xs text-slate-500">{s.staff_id}</p></td>
                  <td>{s.username}</td>
                  <td>{s.job_title}</td>
                  <td><Badge tone={s.role === "teacher" ? "slate" : "blue"}>{t(ROLE_LABEL[s.role])}</Badge></td>
                  <td className="tabular-nums">{s.hourly_rate ? formatMoney(s.hourly_rate, currency) : "–"}</td>
                  <td>
                    {s.employment_status === "active" ? <Badge tone="green">{t("Đang làm")}</Badge> : <Badge>{t("Đã nghỉ")}</Badge>}
                    {s.account?.must_change_password && <span className="ml-1"><Badge tone="amber">{t("Mật khẩu tạm")}</Badge></span>}
                  </td>
                  <td className="text-right"><Link href={`/admin/staff/${s.staff_id}`} className="font-medium text-brand-700">{t("Sửa")}</Link></td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
