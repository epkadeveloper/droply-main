import type { SaveTarget } from "./types";

/** Last resort (for example when IndexedDB is blocked). Only for small transfers. */
export const MEMORY_LIMIT_BYTES = 200 * 1024 * 1024;

export function createMemoryTarget(): SaveTarget {
  return {
    kind: "memory",
    createSink: async (file) => {
      let parts: Uint8Array<ArrayBuffer>[] = [];
      return {
        write: async (chunk) => {
          parts.push(chunk);
        },
        finalize: async () => {
          const blob = new Blob(parts, { type: "application/octet-stream" });
          parts = [];
          return { kind: "download", savedAs: file.name, blob };
        },
        abort: async () => {
          parts = [];
        },
      };
    },
    dispose: async () => undefined,
  };
}
