import type { AppErrorCode } from "@/lib/utils/errors";
import { pickFolder, pickSingleFile, supportsDirectoryPicker, supportsFilePicker } from "./fileSystem";
import { createIndexedDbTarget } from "./indexedDb";
import { MEMORY_LIMIT_BYTES, createMemoryTarget } from "./memory";
import type { SaveTarget, SinkFile } from "./types";

export type SaveMode = "disk" | "browser";

export const canSaveToDisk = (fileCount: number): boolean =>
  fileCount === 1 ? supportsFilePicker() : supportsDirectoryPicker();

export class StorageError extends Error {
  constructor(readonly code: AppErrorCode) {
    super(code);
  }
}

async function browserTarget(files: readonly SinkFile[], sessionId: string): Promise<SaveTarget> {
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (typeof indexedDB !== "undefined") {
    // The estimate is approximate; writes can still fail later with a quota error.
    const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
    if (estimate?.quota !== undefined && estimate.quota - (estimate.usage ?? 0) < total) {
      throw new StorageError("storage_full");
    }
    try {
      return await createIndexedDbTarget(sessionId);
    } catch {
      // Blocked in some private-browsing modes; fall through to memory.
    }
  }
  if (total > MEMORY_LIMIT_BYTES) throw new StorageError("storage_unavailable");
  return createMemoryTarget();
}

/**
 * Chooses where received files go. "disk" opens a system picker, so call this
 * straight from a click handler. Rejects with AbortError if the user dismisses it.
 */
export function createSaveTarget(mode: SaveMode, files: readonly SinkFile[], sessionId: string): Promise<SaveTarget> {
  if (mode === "disk" && canSaveToDisk(files.length)) {
    return files.length === 1 ? pickSingleFile(files[0]!.name) : pickFolder();
  }
  return browserTarget(files, sessionId);
}
