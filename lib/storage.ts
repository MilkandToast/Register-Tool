// Supabase Free plan limits that matter for this app, and how close we are.
// Supabase counts 1 GB as 1024^3 bytes.

const MB = 1024 * 1024;

export const FREE_PLAN = {
  fileBytes: 1024 * MB, // file storage: signature images
  databaseBytes: 500 * MB,
};

// Above this share of a limit the meter turns red and asks for a clean-up.
export const WARN_AT = 0.8;

export interface StorageUsage {
  signature_files: number;
  signature_bytes: number;
  database_bytes: number;
}

export function usageLevel(used: number, limit: number) {
  const share = limit > 0 ? used / limit : 0;
  return { percent: Math.min(100, Math.round(share * 1000) / 10), warn: share >= WARN_AT };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${(bytes / (1024 * MB)).toFixed(2)} GB`;
}
