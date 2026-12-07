export type SinkResult =
  /** Already written to a location the user picked. */
  | { kind: "disk"; savedAs: string }
  /** Held by the browser until the user presses Save. */
  | { kind: "download"; savedAs: string; blob: Blob };

export interface FileSink {
  write(chunk: Uint8Array<ArrayBuffer>): Promise<void>;
  finalize(): Promise<SinkResult>;
  abort(): Promise<void>;
}

export interface SinkFile {
  name: string;
  type: string;
  size: number;
}

export interface SaveTarget {
  readonly kind: "file" | "folder" | "indexeddb" | "memory";
  createSink(file: SinkFile, index: number): Promise<FileSink>;
  /** Releases temporary browser storage. Files already saved to disk are kept. */
  dispose(): Promise<void>;
}
