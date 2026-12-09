"use server";

import { refresh } from "next/cache";
import { ownerServices, requireActor, runAction } from "@/lib/session";

const formObj = (form: FormData) => Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));

export async function createSchoolAction(_prev: unknown, form: FormData) {
  return runAction("create_school", async () => {
    const actor = await requireActor();
    const { school, linked } = await ownerServices().create(actor, formObj(form));
    refresh();
    return { name: school.name, linked };
  }, "Đã tạo trường.");
}

export async function setSchoolStatusAction(schoolId: string, status: "active" | "paused", _prev: unknown, _form: FormData) {
  void _form;
  return runAction("set_school_status", async () => {
    const actor = await requireActor();
    await ownerServices().setStatus(actor, schoolId, status);
    refresh();
  }, status === "paused" ? "Đã tạm dừng trường. Nhân sự của trường không đăng nhập được cho đến khi mở lại." : "Đã mở lại trường.");
}
