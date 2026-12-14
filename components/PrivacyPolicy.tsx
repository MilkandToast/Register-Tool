import { PRIVACY_CONTACT, PRIVACY_VERSION } from "@/lib/privacy";

// Plain-language privacy notice under POPIA (Protection of Personal
// Information Act 4 of 2013).
export function PrivacyPolicy() {
  const { organisation, informationOfficer, email } = PRIVACY_CONTACT;
  return (
    <div className="space-y-4 text-sm leading-relaxed text-slate-700">
      <p className="text-xs text-slate-500">Version {PRIVACY_VERSION}</p>

      <section>
        <h2 className="mb-1 font-semibold text-slate-900">Who we are</h2>
        <p>
          {organisation} runs this attendance system for its classroom programme and its workplace internship
          programme. {organisation} is the responsible
          party for your personal information under the Protection of Personal Information Act (POPIA).
        </p>
      </section>

      <section>
        <h2 className="mb-1 font-semibold text-slate-900">What we collect</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Your name, surname, employee (MAN) number and email address, and for classroom learners your cellphone number.</li>
          <li>
            For classroom learners: your class, and each register you sign, with the time the server recorded it and
            whether you were late.
          </li>
          <li>
            For interns: your region, work location, department and your manager or mentor&apos;s name, and each day
            you mark yourself present. A weekday without a signature is shown as absent.
          </li>
          <li>The signature you draw when you sign a register.</li>
          <li>For classroom learners: the classroom code you typed, and wrong codes entered.</li>
          <li>
            For classroom learners: your device&apos;s location at the moment you sign (latitude, longitude, accuracy
            and distance from the office), if your device shares it. We do not track your location at any other time,
            and we do not ask interns for their location.
          </li>
          <li>For staff: the changes you make, such as opening and closing registers and corrections.</li>
        </ul>
      </section>

      <section>
        <h2 className="mb-1 font-semibold text-slate-900">Why we use it</h2>
        <p>
          Only to keep an accurate attendance register for your programme: to confirm you were present, to produce
          attendance reports for your facilitators, managers and mentors, and to keep a record of corrections. We do not sell
          your information or use it for marketing.
        </p>
      </section>

      <section>
        <h2 className="mb-1 font-semibold text-slate-900">Who can see it</h2>
        <p>
          You can see your own attendance. Your class&apos;s facilitator, the programme manager and the system
          administrator can see the registers of the classes they are responsible for, including signatures. Intern
          attendance, including signatures, is seen by the programme manager and the system administrator, who may
          share attendance reports with your manager or mentor. The
          information is stored with our service providers Supabase (database, hosted in Ireland, EU) and Cloudflare
          (website hosting), who process it only on our instructions. Storing it in the EU is a transfer outside
          South Africa, and the EU has data protection law at least as strong as POPIA.
        </p>
      </section>

      <section>
        <h2 className="mb-1 font-semibold text-slate-900">How long we keep it</h2>
        <p>
          Your attendance records, signatures and location checks are kept until your programme (class or
          internship) is completed. The
          system administrator then deletes them, together with your account. If you leave before the end, your
          account is deactivated and your records are kept until the programme is completed.
        </p>
        <p className="mt-2">
          While the programme runs, the system administrator downloads a copy of each day&apos;s register (PDF and
          Excel) as a backup. {organisation} keeps these copies securely, and this policy applies to them too.
        </p>
      </section>

      <section>
        <h2 className="mb-1 font-semibold text-slate-900">Your rights</h2>
        <p>
          You may ask to see the information we hold about you, ask us to correct it, or object to how we use it.
          Contact {informationOfficer} at {email}. If you are not satisfied, you may complain to the Information
          Regulator (South Africa) at inforegulator.org.za.
        </p>
      </section>

      <section>
        <h2 className="mb-1 font-semibold text-slate-900">Security</h2>
        <p>
          Access is limited by role, staff use two-step sign-in, signature images are private, and every change by
          staff is recorded in an audit log.
        </p>
      </section>
    </div>
  );
}
