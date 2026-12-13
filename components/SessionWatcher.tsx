"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

// Refreshes the page when the class register opens or closes.
export function SessionWatcher({ classId }: { classId: string }) {
  const router = useRouter();
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`sessions-${classId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "attendance_sessions", filter: `class_id=eq.${classId}` },
        () => router.refresh(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [classId, router]);
  return null;
}
