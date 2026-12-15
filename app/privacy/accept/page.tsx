import { redirect } from "next/navigation";
import { AcceptPrivacy } from "@/components/AcceptPrivacy";
import { AuthCard } from "@/components/AuthCard";
import { PrivacyPolicy } from "@/components/PrivacyPolicy";
import { PRIVACY_VERSION } from "@/lib/privacy";
import { getViewer } from "@/lib/session";

export default async function AcceptPrivacyPage() {
  const viewer = await getViewer({ skipPrivacyCheck: true });
  if (viewer.profile?.privacy_version === PRIVACY_VERSION) redirect("/");
  return (
    <AuthCard title="Privacy policy" subtitle="Please read and accept this before you continue.">
      <div className="max-h-[55vh] overflow-y-auto rounded-lg border border-slate-200 p-3">
        <PrivacyPolicy />
      </div>
      <AcceptPrivacy />
    </AuthCard>
  );
}
