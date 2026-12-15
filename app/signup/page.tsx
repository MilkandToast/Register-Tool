"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthCard } from "@/components/AuthCard";
import { isValidCellphone, normaliseCellphone } from "@/lib/format";
import { INTERN_EMAIL_DOMAINS, MAN_NUMBER_LENGTH, cleanManNumber, isInternEmail, isValidManNumber, isValidMentorName, wrongEmailDomain } from "@/lib/intern";
import { PRIVACY_VERSION } from "@/lib/privacy";
import { createClient } from "@/lib/supabase/client";
import { markActive } from "@/lib/idle";
import type { ParticipantType, Region } from "@/lib/types";

export default function SignupPage() {
  const router = useRouter();
  const [kind, setKind] = useState<ParticipantType | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [form, setForm] = useState({
    firstName: "",
    surname: "",
    employeeNumber: "",
    cellphone: "",
    email: "",
    password: "",
    confirm: "",
    regionId: "",
    workLocation: "",
    department: "",
    mentorName: "",
  });
  const [privacy, setPrivacy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm({ ...form, [key]: e.target.value });
  const intern = kind === "intern";

  // the region list is only needed for interns
  useEffect(() => {
    if (!intern || regions.length > 0) return;
    createClient()
      .from("regions")
      .select("id, name, sort_order, active")
      .eq("active", true)
      .order("sort_order")
      .then(({ data }) => setRegions((data ?? []) as Region[]));
  }, [intern, regions.length]);

  const steps = intern ? ["Your details", "Where you work", "Your account"] : ["Your details", "Your account"];
  const last = step === steps.length - 1;

  // Each step checks only its own fields, so the message always points at something on screen.
  function problemOn(n: number): string {
    const employeeNumber = form.employeeNumber.trim();
    const section = steps[n];
    if (section === "Your details") {
      if (!form.firstName.trim() || !form.surname.trim()) return "Please enter your name and surname.";
      if (intern && !isValidManNumber(employeeNumber)) return "Your MAN number must be exactly 5 characters, for example AB123.";
      if (!intern && !/^[A-Za-z0-9-]{1,30}$/.test(employeeNumber)) return "Employee number may only contain letters, numbers and dashes.";
      if (!intern && !isValidCellphone(normaliseCellphone(form.cellphone))) return "Please enter a valid cellphone number, for example 082 123 4567.";
      return "";
    }
    if (section === "Where you work") {
      if (!form.regionId) return "Please choose your region.";
      if (!form.workLocation.trim()) return "Please enter where you work.";
      if (!form.department.trim()) return "Please enter your department.";
      if (!isValidMentorName(form.mentorName)) return "Type your manager or mentor's name, not their MAN number.";
      return "";
    }
    if (intern && !isInternEmail(form.email)) return "Use your TCM work email. Only addresses ending in @tcmacademy.co.za or @tcm.co.za are accepted.";
    if (form.password.length < 10) return "Password must be at least 10 characters.";
    if (!/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) return "Password must contain letters and numbers.";
    if (form.password !== form.confirm) return "Passwords do not match.";
    if (!privacy) return "Please read and accept the privacy policy.";
    return "";
  }

  function goTo(n: number) {
    setError("");
    setStep(n);
    window.scrollTo({ top: 0 });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const problem = problemOn(step);
    if (problem) return setError(problem);
    if (!last) return goTo(step + 1);
    // re-check every step in case something changed on the way back
    for (let n = 0; n < steps.length; n++) {
      const p = problemOn(n);
      if (p) {
        setStep(n);
        return setError(p);
      }
    }
    setError("");
    const cellphone = normaliseCellphone(form.cellphone);
    const employeeNumber = form.employeeNumber.trim();

    setBusy(true);
    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email: form.email.trim(),
      password: form.password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/confirm`,
        data: intern
          ? {
              participant_type: "intern",
              first_name: form.firstName.trim(),
              surname: form.surname.trim(),
              employee_number: employeeNumber.toUpperCase(),
              region_id: form.regionId,
              work_location: form.workLocation.trim(),
              department: form.department.trim(),
              mentor_name: form.mentorName.trim(),
              privacy_version: PRIVACY_VERSION,
            }
          : {
              first_name: form.firstName.trim(),
              surname: form.surname.trim(),
              employee_number: employeeNumber,
              cellphone,
              privacy_version: PRIVACY_VERSION,
            },
      },
    });
    setBusy(false);
    if (error) {
      const msg = error.message.toLowerCase();
      if (msg.includes("database error") || msg.includes("already")) {
        setError("An account with this email or employee number already exists. Try logging in or resetting your password.");
      } else {
        setError(error.message);
      }
      return;
    }
    // With email confirmation off in Supabase, sign-up signs the student in
    // straight away; otherwise they confirm by email first.
    if (data.session) {
      markActive();
      router.replace("/");
      router.refresh();
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <AuthCard title="Check your email">
        <div className="space-y-3 text-sm text-slate-700">
          <p>We sent a confirmation link to <strong>{form.email}</strong>. Open it on this phone to finish creating your account.</p>
          <p>After that, an administrator will approve your account before you can sign in each day.</p>
          <Link href="/login" className="btn-secondary w-full">Back to log in</Link>
        </div>
      </AuthCard>
    );
  }

  if (!kind) {
    return (
      <AuthCard title="Create your account" subtitle="Which describes you?">
        <div className="space-y-3">
          <button type="button" className="btn-secondary w-full flex-col items-start py-3 text-left" onClick={() => { setKind("student"); setStep(0); }}>
            <span className="font-semibold">Classroom learner</span>
            <span className="block text-sm font-normal text-slate-600">System Support or Technical Support class at the TCM office</span>
          </button>
          <button type="button" className="btn-secondary w-full flex-col items-start py-3 text-left" onClick={() => { setKind("intern"); setStep(0); }}>
            <span className="font-semibold">Workplace intern</span>
            <span className="block text-sm font-normal text-slate-600">Intern at a TCM site anywhere in the country</span>
          </button>
          <p className="text-center text-sm">
            Already have an account? <Link href="/login" className="text-brand-600 hover:underline">Log in</Link>
          </p>
        </div>
      </AuthCard>
    );
  }

  const section = steps[step];
  return (
    <AuthCard
      title={intern ? "Create your intern account" : "Create your account"}
      subtitle={intern ? "Use your own details and your TCM email address." : "Use your own details. Your employee number must match TCM records."}
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div>
          <p className="text-sm font-medium text-slate-700" aria-live="polite">
            Step {step + 1} of {steps.length}: {section}
          </p>
          <div className="mt-2 flex gap-1.5" aria-hidden="true">
            {steps.map((name, n) => (
              <span key={name} className={`h-1.5 flex-1 rounded-full ${n <= step ? "bg-brand-600" : "bg-slate-200"}`} />
            ))}
          </div>
        </div>
        {error && <p className="alert-error" role="alert">{error}</p>}
        {section === "Your details" && (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="firstName">Name</label>
                <input id="firstName" autoComplete="given-name" required className="input" value={form.firstName} onChange={set("firstName")} />
              </div>
              <div>
                <label className="label" htmlFor="surname">Surname</label>
                <input id="surname" autoComplete="family-name" required className="input" value={form.surname} onChange={set("surname")} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="employeeNumber">{intern ? "MAN number" : "Employee number"}</label>
              {intern ? (
                <>
                  <input
                    id="employeeNumber"
                    required
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={MAN_NUMBER_LENGTH}
                    placeholder="AB123"
                    aria-describedby="man-help"
                    className="input font-mono tracking-widest uppercase"
                    value={form.employeeNumber}
                    onChange={(e) => setForm((f) => ({ ...f, employeeNumber: cleanManNumber(e.target.value) }))}
                  />
                  <p id="man-help" className={`mt-1 text-xs ${form.employeeNumber && !isValidManNumber(form.employeeNumber) && form.employeeNumber.length === MAN_NUMBER_LENGTH ? "text-red-700" : "text-slate-500"}`}>
                    {form.employeeNumber.length === MAN_NUMBER_LENGTH && !isValidManNumber(form.employeeNumber)
                      ? "That doesn't look like a MAN number. It starts with 2 letters and ends with 2 numbers, for example AB123."
                      : `Exactly ${MAN_NUMBER_LENGTH} characters, for example AB123. ${form.employeeNumber.length}/${MAN_NUMBER_LENGTH}`}
                  </p>
                </>
              ) : (
                <input id="employeeNumber" required className="input" value={form.employeeNumber} onChange={set("employeeNumber")} />
              )}
            </div>
            {!intern && (
              <div>
                <label className="label" htmlFor="cellphone">Cellphone number</label>
                <input id="cellphone" type="tel" autoComplete="tel" required placeholder="082 123 4567" className="input" value={form.cellphone} onChange={set("cellphone")} />
              </div>
            )}
          </>
        )}
        {section === "Where you work" && (
          <>
            <div>
              <label className="label" htmlFor="region">Region</label>
              <select id="region" required className="input" value={form.regionId} onChange={set("regionId")}>
                <option value="">Choose your region</option>
                {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="workLocation">Location</label>
                <input id="workLocation" required maxLength={100} placeholder="Site or town" className="input" value={form.workLocation} onChange={set("workLocation")} />
              </div>
              <div>
                <label className="label" htmlFor="department">Department</label>
                <input id="department" required maxLength={100} className="input" value={form.department} onChange={set("department")} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="mentorName">Manager or mentor&apos;s name</label>
              <input id="mentorName" required maxLength={100} autoComplete="off" placeholder="Name and surname" className="input" value={form.mentorName} onChange={set("mentorName")} />
              <p className="mt-1 text-xs text-slate-500">Their name only, not their MAN number.</p>
            </div>
          </>
        )}
        {section === "Your account" && (
          <>
            <div>
              <label className="label" htmlFor="email">{intern ? "TCM work email" : "Email"}</label>
              {intern && (
                <div id="email-rule" className="mb-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                  <p className="font-medium">Only these work emails are allowed:</p>
                  <ul className="mt-1 list-disc pl-5">
                    {INTERN_EMAIL_DOMAINS.map((d) => <li key={d}>name.surname<strong>@{d}</strong></li>)}
                  </ul>
                  <p className="mt-1 text-xs">Gmail, Outlook.com, Yahoo and other personal emails will not work.</p>
                </div>
              )}
              <input id="email" type="email" autoComplete="email" required aria-describedby={intern ? "email-rule" : undefined} placeholder={intern ? "name.surname@tcmacademy.co.za" : undefined} className="input" value={form.email} onChange={set("email")} />
              {intern && wrongEmailDomain(form.email) && (
                <p className="mt-1 text-xs font-medium text-red-700" role="alert">
                  @{wrongEmailDomain(form.email)} is not a TCM work email. Use @{INTERN_EMAIL_DOMAINS.join(" or @")}.
                </p>
              )}
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <input id="password" type="password" autoComplete="new-password" required className="input" value={form.password} onChange={set("password")} />
              <p className="mt-1 text-xs text-slate-500">At least 10 characters, with letters and numbers.</p>
            </div>
            <div>
              <label className="label" htmlFor="confirm">Confirm password</label>
              <input id="confirm" type="password" autoComplete="new-password" required className="input" value={form.confirm} onChange={set("confirm")} />
            </div>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-brand-600" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />
              <span>
                I have read the{" "}
                <Link href="/privacy" target="_blank" className="text-brand-600 hover:underline">privacy policy</Link>{" "}
                and agree to TCM using my information as described.
              </span>
            </label>
          </>
        )}
        <div className="flex gap-3">
          <button
            type="button"
            className="btn-secondary min-h-12 flex-1"
            onClick={() => {
              if (step > 0) return goTo(step - 1);
              setKind(null);
              setError("");
            }}
          >
            Back
          </button>
          <button className="btn-primary min-h-12 flex-[2]" disabled={busy}>
            {last ? (busy ? "Creating account..." : "Create account") : "Next"}
          </button>
        </div>
        <p className="text-center text-sm">
          Already have an account? <Link href="/login" className="text-brand-600 hover:underline">Log in</Link>
        </p>
      </form>
    </AuthCard>
  );
}
