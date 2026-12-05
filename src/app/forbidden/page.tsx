import { LinkButton, Card } from "@/components/ui";

export const metadata = { title: "No access" };

export default function Forbidden() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Card className="max-w-sm p-6 text-center">
        <h1 className="text-lg font-bold">You don&apos;t have access to this page</h1>
        <p className="mt-2 text-sm text-slate-500">If you think this is a mistake, contact the school administrator.</p>
        <LinkButton href="/" className="mt-5">Go to my dashboard</LinkButton>
      </Card>
    </main>
  );
}
