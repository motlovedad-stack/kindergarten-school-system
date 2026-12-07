import { LinkButton, Card } from "@/components/ui";

export const metadata = { title: "Không có quyền" };

export default function Forbidden() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Card className="max-w-sm p-6 text-center">
        <h1 className="text-lg font-bold">Bạn không có quyền truy cập trang này</h1>
        <p className="mt-2 text-sm text-slate-500">Nếu bạn nghĩ đây là nhầm lẫn, hãy liên hệ quản trị viên của trường.</p>
        <LinkButton href="/" className="mt-5">Về trang của tôi</LinkButton>
      </Card>
    </main>
  );
}
