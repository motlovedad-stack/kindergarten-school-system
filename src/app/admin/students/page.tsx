import Link from "next/link";
import { requirePageActor, services } from "@/lib/session";
import { Card, PageHeader, Table, LinkButton, Badge, EmptyState, buttonClass } from "@/components/ui";

export const metadata = { title: "Students" };

function age(dob: string) {
  if (!dob) return "";
  const d = new Date(dob);
  const n = new Date();
  let y = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) y--;
  return `${y}`;
}

export default async function StudentsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requirePageActor("students:manage");
  const sp = await searchParams;
  const svc = services().students;
  const status = sp.status ?? "active";
  const [list, classes] = await Promise.all([svc.list(actor, { q: sp.q, classId: sp.class, status: status === "all" ? undefined : status }), svc.listClasses(actor)]);
  const cls = new Map(classes.map((c) => [c.class_id, c.class_name]));
  return (
    <>
      <PageHeader title="Students" subtitle={`${list.length} shown`} actions={<LinkButton href="/admin/students/new">+ Add student</LinkButton>} />
      <Card className="mb-4 p-4">
        <form method="get" className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <input name="q" defaultValue={sp.q} placeholder="Search name, parent, phone…" className="field col-span-2" />
          <select name="class" defaultValue={sp.class ?? ""} className="field">
            <option value="">All classes</option>
            {classes.map((c) => <option key={c.class_id} value={c.class_id}>{c.class_name}</option>)}
          </select>
          <select name="status" defaultValue={status} className="field">
            <option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All</option>
          </select>
          <button className={buttonClass("secondary")}>Search</button>
        </form>
      </Card>
      <Card>
        {list.length === 0 ? <EmptyState>No students found.</EmptyState> : (
          <Table>
            <thead><tr><th>Name</th><th>Age</th><th>Class</th><th>Parent / guardian</th><th>Parent phone</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.student_id}>
                  <td><p className="font-medium">{s.full_name}</p><p className="text-xs text-slate-500">{s.student_id}</p></td>
                  <td>{age(s.date_of_birth)}</td>
                  <td>{cls.get(s.class_id) ?? "–"}</td>
                  <td>{s.parent_name}</td>
                  <td className="whitespace-nowrap">{s.parent_phone && <a href={`tel:${s.parent_phone.replace(/\s/g, "")}`} className="text-brand-700">{s.parent_phone}</a>}</td>
                  <td>{s.status === "active" ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}</td>
                  <td className="text-right"><Link href={`/admin/students/${s.student_id}`} className="font-medium text-brand-700">Edit</Link></td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
