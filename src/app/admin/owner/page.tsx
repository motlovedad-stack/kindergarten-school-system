import { getT } from "@/lib/i18n/server";
import { ownerServices, requireOwnerPage } from "@/lib/session";
import { Badge, Card, PageHeader, Table } from "@/components/ui";
import { NewSchoolForm } from "./new-school-form";
import { SchoolStatusButton } from "./status-button";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Các trường") };
}

export default async function OwnerPage() {
  const t = await getT();
  const actor = await requireOwnerPage();
  const schools = await ownerServices().list(actor);
  return (
    <>
      <PageHeader title={t("Các trường")} subtitle={t("Chỉ chủ hệ thống thấy trang này. Tạo trường mới, tạm dừng hoặc mở lại một trường.")} />
      <Card className="mb-6 overflow-hidden">
        <Table>
          <thead>
            <tr>
              <th>{t("Trường")}</th>
              <th>{t("Mã")}</th>
              <th>{t("Hiệu trưởng")}</th>
              <th className="text-right">{t("Nhân sự")}</th>
              <th className="text-right">{t("Học sinh")}</th>
              <th className="text-right">{t("Lớp học")}</th>
              <th>{t("Trạng thái")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {schools.map((s) => (
              <tr key={s.school_id}>
                <td className="font-medium">
                  {s.name}
                  {s.school_id === actor.school_id && <span className="ml-2 text-xs font-normal text-slate-500">{t("(đang làm việc)")}</span>}
                </td>
                <td className="text-slate-500">{s.code}</td>
                <td>{s.principals.join(", ") || "—"}</td>
                <td className="text-right tabular-nums">{s.staff}</td>
                <td className="text-right tabular-nums">{s.students}</td>
                <td className="text-right tabular-nums">{s.classes}</td>
                <td>{s.status === "active" ? <Badge tone="green">{t("Hoạt động")}</Badge> : <Badge tone="amber">{t("Tạm dừng")}</Badge>}</td>
                <td className="text-right">{s.school_id !== actor.school_id && <SchoolStatusButton schoolId={s.school_id} status={s.status === "active" ? "active" : "paused"} />}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      <NewSchoolForm />
    </>
  );
}
