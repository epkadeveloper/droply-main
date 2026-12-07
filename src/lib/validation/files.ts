import type { TransferLimits } from "@/config/runtime";
import { formatBytes } from "@/lib/utils/format";

export interface FileLike {
  name: string;
  size: number;
}

/** Returns a user-facing problem with the selection, or null when it is allowed. */
export function checkLimits(files: readonly FileLike[], limits: TransferLimits): string | null {
  if (files.length === 0) return "Choose at least one file.";
  if (files.length > limits.maxFiles) return `You can share up to ${limits.maxFiles} files at once.`;
  if (limits.maxFileSizeBytes > 0) {
    const oversized = files.find((file) => file.size > limits.maxFileSizeBytes);
    if (oversized) return `“${oversized.name}” is larger than the ${formatBytes(limits.maxFileSizeBytes)} per-file limit.`;
  }
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (limits.maxTotalSizeBytes > 0 && total > limits.maxTotalSizeBytes) {
    return `The total exceeds the ${formatBytes(limits.maxTotalSizeBytes)} limit.`;
  }
  return null;
}
