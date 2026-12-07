/** File System Access API sinks: bytes are streamed straight to the chosen location. */
import { numberedFileName } from "@/lib/security/filename";
import type { FileSink, SaveTarget } from "./types";

interface PickerWindow {
  showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
  showDirectoryPicker?: (options: { mode: "readwrite" }) => Promise<FileSystemDirectoryHandle>;
}

const pickers = (): PickerWindow => globalThis as unknown as PickerWindow;

export const supportsFilePicker = (): boolean => typeof pickers().showSaveFilePicker === "function";
export const supportsDirectoryPicker = (): boolean => typeof pickers().showDirectoryPicker === "function";

async function sinkFor(handle: FileSystemFileHandle): Promise<FileSink> {
  // The browser writes to a temporary file and only replaces the target on close().
  const writable = await handle.createWritable();
  return {
    write: (chunk) => writable.write(chunk),
    finalize: async () => {
      await writable.close();
      return { kind: "disk", savedAs: handle.name };
    },
    abort: async () => {
      await writable.abort().catch(() => undefined);
    },
  };
}

/** Must be called directly from a user gesture. */
export async function pickSingleFile(suggestedName: string): Promise<SaveTarget> {
  const handle = await pickers().showSaveFilePicker!({ suggestedName });
  return { kind: "file", createSink: () => sinkFor(handle), dispose: async () => undefined };
}

async function exists(directory: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await directory.getFileHandle(name);
    return true;
  } catch (error) {
    // TypeMismatchError means a folder already uses the name.
    return !(error instanceof DOMException && error.name === "NotFoundError");
  }
}

/** Never overwrites: existing names get a numbered suffix. */
export async function unusedFileName(directory: FileSystemDirectoryHandle, name: string): Promise<string> {
  for (let attempt = 1; attempt <= 1000; attempt += 1) {
    const candidate = numberedFileName(name, attempt);
    if (!(await exists(directory, candidate))) return candidate;
  }
  throw new DOMException("No free file name", "InvalidModificationError");
}

/** Must be called directly from a user gesture. */
export async function pickFolder(): Promise<SaveTarget> {
  const directory = await pickers().showDirectoryPicker!({ mode: "readwrite" });
  return {
    kind: "folder",
    createSink: async (file) => {
      const name = await unusedFileName(directory, file.name);
      return sinkFor(await directory.getFileHandle(name, { create: true }));
    },
    dispose: async () => undefined,
  };
}
