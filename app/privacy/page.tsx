import Link from "next/link";
import { AuthCard } from "@/components/AuthCard";
import { PrivacyPolicy } from "@/components/PrivacyPolicy";

export default function PrivacyPage() {
  return (
    <AuthCard title="Privacy policy">
      <PrivacyPolicy />
      <Link href="/" className="btn-secondary mt-5 w-full">Back</Link>
    </AuthCard>
  );
}
