import type { SaveTarget } from "@/lib/file-transfer/sinks/types";

/** Records what the receiver writes, plus how it cleans up. */
export function recordingTarget(options: { failWrite?: DOMException; writeDelayMs?: number } = {}) {
  const files = new Map<number, Uint8Array[]>();
  const log = { finalized: [] as number[], aborted: [] as number[], disposed: false };
  const target: SaveTarget = {
    kind: "memory",
    createSink: async (file, index) => {
      files.set(index, []);
      return {
        write: async (chunk) => {
          if (options.writeDelayMs) await new Promise((r) => setTimeout(r, options.writeDelayMs));
          if (options.failWrite) throw options.failWrite;
          files.get(index)!.push(chunk.slice());
        },
        finalize: async () => {
          log.finalized.push(index);
          return { kind: "download", savedAs: file.name, blob: new Blob(files.get(index) as Uint8Array<ArrayBuffer>[]) };
        },
        abort: async () => {
          log.aborted.push(index);
        },
      };
    },
    dispose: async () => {
      log.disposed = true;
    },
  };
  const bytes = async (index: number) => new Uint8Array(await new Blob(files.get(index) as Uint8Array<ArrayBuffer>[]).arrayBuffer());
  return { target, log, bytes };
}
