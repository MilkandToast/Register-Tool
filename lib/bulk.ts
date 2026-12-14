import type { AccountStatus } from "@/lib/types";

export type BulkAction = "approve" | "assign" | "deactivate" | "reactivate" | "delete";

export interface BulkTarget {
  id: string;
  status: AccountStatus;
  classId: string | null;
  // interns are approved without a class
  noClassNeeded?: boolean;
}

// Whether a bulk action applies to this student. Students it doesn't apply
// to are skipped, and the summary says how many.
export function appliesTo(action: BulkAction, p: BulkTarget, classId?: string | null): boolean {
  switch (action) {
    case "approve":
      // approving needs a class: either the student has one, or one is chosen
      return p.status === "pending" && !!(p.noClassNeeded || p.classId || classId);
    case "assign":
      return !!classId && p.classId !== classId;
    case "deactivate":
      return p.status !== "deactivated";
    case "reactivate":
      return p.status === "deactivated";
    case "delete":
      return true;
  }
}

export interface BulkResult<T> {
  done: T[];
  failed: { item: T; message: string }[];
}

// Runs one call per item, one after another, and keeps going past failures
// so one bad row doesn't stop the batch.
export async function runBulk<T>(
  items: T[],
  fn: (item: T) => PromiseLike<{ error: { message: string } | null }>,
  onProgress?: (done: number) => void,
): Promise<BulkResult<T>> {
  const result: BulkResult<T> = { done: [], failed: [] };
  let n = 0;
  for (const item of items) {
    try {
      const { error } = await fn(item);
      if (error) result.failed.push({ item, message: error.message });
      else result.done.push(item);
    } catch (e) {
      result.failed.push({ item, message: (e as Error).message });
    }
    onProgress?.(++n);
  }
  return result;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function bulkSummary(verb: string, done: number, failed: number, skipped: number, noun = "student"): string {
  const parts = [`${plural(done, noun)} ${verb}.`];
  if (skipped) parts.push(`${plural(skipped, noun)} skipped because it didn't apply to them.`);
  if (failed) parts.push(`${plural(failed, noun)} failed (details below).`);
  return parts.join(" ");
}
