import Link from "next/link";
import { requirePageActor, services } from "@/lib/session";
import { Card, PageHeader, Table, LinkButton, Badge, EmptyState } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/domain/permissions";
import { formatVnd } from "@/lib/domain/payroll";

export const metadata = { title: "Staff" };

export default async function StaffPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor("staff:manage");
  const sp = await searchParams;
  const showInactive = sp.show === "all";
  const list = (await services().staff.list(actor)).filter((s) => showInactive || s.employment_status === "active");
  return (
    <>
      <PageHeader
        title="Staff"
        subtitle={`${list.length} ${showInactive ? "total" : "active"}`}
        actions={
          <>
            <Link href={showInactive ? "/admin/staff" : "/admin/staff?show=all"} className="self-center text-sm font-medium text-brand-700">{showInactive ? "Hide inactive" : "Show inactive"}</Link>
            <LinkButton href="/admin/staff/new">+ Add staff</LinkButton>
          </>
        }
      />
      <Card>
        {list.length === 0 ? <EmptyState>No staff yet.</EmptyState> : (
          <Table>
            <thead><tr><th>Name</th><th>Username</th><th>Job title</th><th>Role</th><th>Hourly rate</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.staff_id}>
                  <td><p className="font-medium">{s.full_name}</p><p className="text-xs text-slate-500">{s.staff_id}</p></td>
                  <td>{s.username}</td>
                  <td>{s.job_title}</td>
                  <td><Badge tone={s.role === "teacher" ? "slate" : "blue"}>{ROLE_LABEL[s.role]}</Badge></td>
                  <td className="tabular-nums">{s.hourly_rate ? formatVnd(s.hourly_rate) : "–"}</td>
                  <td>
                    {s.employment_status === "active" ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}
                    {s.account?.must_change_password && <span className="ml-1"><Badge tone="amber">Temp password</Badge></span>}
                  </td>
                  <td className="text-right"><Link href={`/admin/staff/${s.staff_id}`} className="font-medium text-brand-700">Edit</Link></td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
