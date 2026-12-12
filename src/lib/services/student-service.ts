import type { Repositories } from "../repositories/types";
import type { Actor, SchoolClass, Student } from "../domain/types";
import { newId, ID_PREFIX } from "../domain/ids";
import { NotFoundError } from "../repositories/driver";
import { ValidationError } from "../errors";
import { classSchema, parse, studentSchema } from "../validation/schemas";
import { assertCan, diff } from "./util";
import { auditAdmin } from "./audit";

export function studentService(repos: Repositories) {
  async function assertClass(classId: string) {
    if (!classId) return;
    const cls = await repos.classes.findById(classId);
    if (!cls) throw new ValidationError("Lớp không tồn tại.");
    // A student's own class is a kindergarten (homeroom) class; course classes take students through enrollments.
    if (cls.kind === "course") throw new ValidationError("Đây là lớp của khóa học. Hãy ghi danh học sinh vào lớp này.");
  }
  return {
    async list(actor: Actor, f: { q?: string; classId?: string; status?: string } = {}) {
      assertCan(actor, "students:manage");
      let rows = await repos.students.list();
      if (f.q) {
        const q = f.q.trim().toLowerCase();
        rows = rows.filter((s) => s.full_name.toLowerCase().includes(q) || s.parent_name.toLowerCase().includes(q) || s.student_id.toLowerCase().includes(q) || s.parent_phone.replace(/\s/g, "").includes(q.replace(/\s/g, "")));
      }
      if (f.classId) rows = rows.filter((s) => s.class_id === f.classId);
      if (f.status) rows = rows.filter((s) => s.status === f.status);
      return rows.sort((a, b) => a.full_name.localeCompare(b.full_name, "vi"));
    },
    async get(actor: Actor, id: string) {
      assertCan(actor, "students:manage");
      const s = await repos.students.findById(id);
      if (!s) throw new NotFoundError("Học sinh");
      return s;
    },
    async create(actor: Actor, raw: unknown) {
      assertCan(actor, "students:manage");
      const input = parse(studentSchema, raw);
      await assertClass(input.class_id);
      const ts = new Date().toISOString();
      const student: Student = { student_id: newId(ID_PREFIX.student), ...input, created_at: ts, updated_at: ts };
      await repos.students.create(student);
      await auditAdmin(repos, { entity_type: "student", entity_id: student.student_id, action: "create", old: null, new: { class_id: student.class_id, status: student.status }, by: actor.user_id });
      return student;
    },
    async update(actor: Actor, id: string, raw: unknown) {
      assertCan(actor, "students:manage");
      const input = parse(studentSchema, raw);
      await assertClass(input.class_id);
      const current = await repos.students.findById(id);
      if (!current) throw new NotFoundError("Học sinh");
      const updated = await repos.students.update(id, { ...input, updated_at: new Date().toISOString() });
      const d = diff(current, updated);
      // Audit which fields changed, not the children's personal values.
      if (Object.keys(d.new).length)
        await auditAdmin(repos, { entity_type: "student", entity_id: id, action: "update", old: null, new: { changed_fields: Object.keys(d.new) }, by: actor.user_id });
      return updated;
    },
    async listClasses(actor: Actor) {
      assertCan(actor, "students:manage");
      // Kindergarten classes only; course classes are managed in courseService.
      return (await repos.classes.list()).filter((c) => c.kind !== "course").sort((a, b) => a.class_name.localeCompare(b.class_name, "vi"));
    },
    async saveClass(actor: Actor, id: string | null, raw: unknown) {
      assertCan(actor, "students:manage");
      const input = parse(classSchema, raw);
      if (input.assigned_teacher && !(await repos.staff.findById(input.assigned_teacher))) throw new ValidationError("Giáo viên không tồn tại.");
      if (!id) {
        const c: SchoolClass = { class_id: newId(ID_PREFIX.class), ...input };
        await repos.classes.create(c);
        await auditAdmin(repos, { entity_type: "class", entity_id: c.class_id, action: "create", old: null, new: c, by: actor.user_id });
        return c;
      }
      const current = await repos.classes.findById(id);
      if (!current) throw new NotFoundError("Lớp");
      if (current.kind === "course") throw new ValidationError("Đây là lớp của khóa học.");
      const updated = await repos.classes.update(id, input);
      const d = diff(current, updated);
      if (Object.keys(d.new).length) await auditAdmin(repos, { entity_type: "class", entity_id: id, action: "update", old: d.old, new: d.new, by: actor.user_id });
      return updated;
    },
  };
}
