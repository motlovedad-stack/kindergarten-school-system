import Link from "next/link";
import { Card } from "@/components/ui";

export const metadata = { title: "Privacy & location notice" };

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Card className="space-y-4 p-6 text-sm leading-relaxed text-slate-700">
        <h1 className="text-xl font-bold text-slate-900">Privacy &amp; location notice</h1>
        <section>
          <h2 className="font-semibold text-slate-900">What location data we collect</h2>
          <p>
            Only when you press <strong>Clock in</strong> or <strong>Clock out</strong>, your phone is asked for one reading of
            your location. We save the latitude, longitude, the accuracy reported by your phone (in metres), the distance from
            the school, and the time recorded by our server.
          </p>
        </section>
        <section>
          <h2 className="font-semibold text-slate-900">What we do not do</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>We never track your location continuously or in the background.</li>
            <li>We do not collect location when you simply open or use the app.</li>
            <li>We do not share your location with anyone outside the school&apos;s management.</li>
          </ul>
        </section>
        <section>
          <h2 className="font-semibold text-slate-900">Why we collect it</h2>
          <p>
            Teachers are paid by the hour. The location reading helps the school confirm that working hours were recorded at
            school. A reading outside the allowed area or with poor accuracy is <strong>not</strong> rejected automatically:
            it is marked for an administrator to review, because phone GPS is not always precise and does not prove identity.
          </p>
        </section>
        <section>
          <h2 className="font-semibold text-slate-900">If you decline location access</h2>
          <p>You can still clock in and out. The record will be marked &quot;No location&quot; and reviewed by an administrator.</p>
        </section>
        <section>
          <h2 className="font-semibold text-slate-900">Who can see it and how long we keep it</h2>
          <p>
            Only the principal and administrators can see attendance locations. Records are kept as part of payroll and
            employment records. Every change an administrator makes is logged with who made it, when and why. Contact the
            school office to ask about or correct your data.
          </p>
        </section>
        <section>
          <h2 className="font-semibold text-slate-900">Children&apos;s information</h2>
          <p>Student and parent details are visible only to the principal and administrators, and are never shown to the public.</p>
        </section>
        <p><Link href="/" className="font-medium text-brand-700 hover:underline">Back to the app</Link></p>
      </Card>
    </main>
  );
}
