import { sanitizeFileName } from "@/lib/security/filename";
import { ChunkTracker, bytesForChunks, decodeFrame, type Frame } from "./chunks";
import type { TransferChannel } from "./channel";
import { parseMessage, senderMessageSchema, type FileMeta, type Manifest, type ReceiverMessage, type SenderMessage } from "./messages";
import { SpeedMeter, buildProgress, type TransferProgress } from "./progress";
import type { FileSink, SaveTarget, SinkResult } from "./sinks/types";

export type ReceiverFailure = "protocol_error" | "storage_full" | "permission_denied" | "storage_unavailable" | "sender_failed";

export interface ReceivedFile {
  index: number;
  file: FileMeta;
  result: SinkResult;
}

export interface ReceiverEvents {
  /** The sender announced its files; the user must accept before data flows. */
  onOffer(files: FileMeta[]): void;
  onProgress(progress: TransferProgress): void;
  onFile(received: ReceivedFile): void;
  /** Every file is stored on this device. */
  onCompleted(): void;
  /** The sender confirmed completion; the connection can be closed. */
  onSenderConfirmed(): void;
  onCancelled(): void;
  onFailed(reason: ReceiverFailure): void;
  onStalled(): void;
}

export interface ReceiverOptions {
  stallTimeoutMs?: number;
  ackEveryBytes?: number;
  busyIntervalMs?: number;
}

interface FileState {
  meta: FileMeta;
  tracker: ChunkTracker;
  stored: number;
  sink: FileSink | null;
  done: boolean;
}

export function storageFailure(error: unknown): ReceiverFailure {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "QuotaExceededError") return "storage_full";
  if (name === "NotAllowedError" || name === "SecurityError") return "permission_denied";
  return "storage_unavailable";
}

export class FileReceiver {
  private readonly options: Required<ReceiverOptions>;
  private channel: TransferChannel | null = null;
  private manifest: Manifest | null = null;
  private target: SaveTarget | null = null;
  private files: FileState[] = [];
  /** Serialises storage writes; they survive a dropped connection. */
  private queue: Promise<void> = Promise.resolve();
  private stopped = false;
  private completed = false;
  private unacked = 0;
  private run = 0;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private unlisten: (() => void) | null = null;
  private readonly meter = new SpeedMeter();
  private lastReport = 0;

  constructor(
    private readonly events: ReceiverEvents,
    options: ReceiverOptions = {},
  ) {
    this.options = { stallTimeoutMs: 30_000, ackEveryBytes: 1024 * 1024, busyIntervalMs: 5000, ...options };
  }

  get isAccepted(): boolean {
    return this.target !== null;
  }

  get isCompleted(): boolean {
    return this.completed;
  }

  attach(channel: TransferChannel): void {
    if (this.stopped) return;
    this.detach();
    this.channel = channel;
    const run = this.run;
    const onMessage = (event: { data: unknown }) => {
      if (run !== this.run || this.stopped) return;
      if (typeof event.data === "string") {
        const message = parseMessage(senderMessageSchema, event.data);
        if (!message) return this.fail("protocol_error");
        this.receive(message);
      } else if (event.data instanceof ArrayBuffer) {
        const frame = decodeFrame(event.data);
        if (!frame) return this.fail("protocol_error");
        this.receiveFrame(frame);
      } else {
        this.fail("protocol_error");
      }
    };
    channel.addEventListener("message", onMessage);
    this.unlisten = () => channel.removeEventListener("message", onMessage);
  }

  detach(): void {
    this.run += 1;
    this.unlisten?.();
    this.unlisten = null;
    this.channel = null;
    this.clearStallTimer();
    this.meter.reset();
  }

  /** Starts the transfer into the destination the user chose. */
  accept(target: SaveTarget): void {
    if (this.stopped || this.target || !this.manifest) return;
    this.target = target;
    this.sendAccept();
    this.report(true);
  }

  async cancel(): Promise<void> {
    if (this.stopped) return;
    this.post({ type: "cancel" });
    await this.stop();
  }

  /** Releases temporary storage, including downloadable results. */
  async dispose(): Promise<void> {
    await this.stop();
    await this.target?.dispose().catch(() => undefined);
  }

  private async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.detach();
    await this.queue.catch(() => undefined);
    await Promise.all(this.files.filter((f) => !f.done).map((f) => f.sink?.abort().catch(() => undefined)));
  }

  private fail(reason: ReceiverFailure): void {
    if (this.stopped || this.completed) return;
    this.post({ type: "fail" });
    void this.stop();
    this.events.onFailed(reason);
  }

  private post(message: ReceiverMessage): void {
    if (this.channel?.readyState === "open") this.channel.send(JSON.stringify(message));
  }

  private receive(message: SenderMessage): void {
    if (message.type === "manifest") return this.receiveManifest(message);
    if (message.type === "complete") {
      if (!this.completed) return this.enqueue(async () => this.events.onSenderConfirmed());
      return this.events.onSenderConfirmed();
    }
    if (message.type === "cancel") {
      if (this.completed) return;
      void this.stop();
      return this.events.onCancelled();
    }
    if (message.type === "fail") return this.fail("sender_failed");
    this.armStallTimer();
    this.finishFile(message.fileIndex);
  }

  private receiveManifest(message: Manifest): void {
    const manifest: Manifest = {
      ...message,
      files: message.files.map((file) => ({ ...file, name: sanitizeFileName(file.name) })),
    };
    if (this.manifest && this.target) {
      // Resuming: the announced files must be exactly the ones already accepted.
      if (JSON.stringify(manifest) !== JSON.stringify(this.manifest)) return this.fail("protocol_error");
      const run = this.run;
      // Report stored chunks only after earlier writes have settled.
      this.enqueue(async () => {
        if (run === this.run) this.sendAccept();
      });
      return;
    }
    this.manifest = manifest;
    this.files = manifest.files.map((meta) => ({
      meta,
      tracker: new ChunkTracker(meta.size, manifest.chunkSize),
      stored: 0,
      sink: null,
      done: false,
    }));
    this.events.onOffer(manifest.files);
  }

  private sendAccept(): void {
    this.unacked = 0;
    this.post({ type: "accept", sessionId: this.manifest!.sessionId, next: this.files.map((f) => f.tracker.next) });
    if (!this.completed) this.armStallTimer();
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue.then(async () => {
      if (this.stopped) return;
      try {
        await task();
      } catch (error) {
        this.fail(storageFailure(error));
      }
    });
  }

  private receiveFrame({ fileIndex, chunkIndex, payload }: Frame): void {
    const state = this.files[fileIndex];
    // Data is only legal after acceptance and strictly in order.
    if (!this.target || !state || !state.tracker.accept(chunkIndex, payload.byteLength)) {
      return this.fail("protocol_error");
    }
    this.armStallTimer();
    this.enqueue(async () => {
      state.sink ??= await this.target!.createSink(state.meta, fileIndex);
      await state.sink.write(payload);
      state.stored = chunkIndex + 1;
      this.unacked += payload.byteLength;
      if (this.unacked >= this.options.ackEveryBytes || state.stored === state.meta.totalChunks) {
        this.unacked = 0;
        this.post({ type: "ack", fileIndex, chunks: state.stored });
      }
      this.report(false);
    });
  }

  private finishFile(fileIndex: number): void {
    const state = this.files[fileIndex];
    if (!this.target || !state || !state.tracker.complete) return this.fail("protocol_error");
    this.enqueue(async () => {
      if (!state.done) {
        // Large files can take a while to commit; keep both stall timers quiet.
        this.clearStallTimer();
        const keepAlive = setInterval(() => this.post({ type: "busy" }), this.options.busyIntervalMs);
        try {
          state.sink ??= await this.target!.createSink(state.meta, fileIndex); // empty file
          const result = await state.sink.finalize();
          if (result.kind === "download" && result.blob.size !== state.meta.size) {
            throw new DOMException("Size mismatch", "DataError");
          }
          if (this.stopped) return;
          state.done = true;
          this.events.onFile({ index: fileIndex, file: state.meta, result });
        } finally {
          clearInterval(keepAlive);
        }
      }
      this.post({ type: "file-saved", fileIndex });
      this.report(true);
      if (this.files.every((f) => f.done)) {
        this.clearStallTimer();
        if (!this.completed) {
          this.completed = true;
          this.events.onCompleted();
        }
      } else if (this.channel) {
        this.armStallTimer();
      }
    });
  }

  private report(force: boolean): void {
    const files = this.files.map((f) => ({
      id: f.meta.id,
      name: f.meta.name,
      size: f.meta.size,
      type: f.meta.type,
      transferred: bytesForChunks(f.stored, f.meta.size, this.manifest!.chunkSize),
    }));
    this.meter.record(files.reduce((sum, file) => sum + file.transferred, 0));
    // Avoid re-rendering the UI for every chunk.
    const time = performance.now();
    if (!force && time - this.lastReport < 120) return;
    this.lastReport = time;
    this.events.onProgress(buildProgress(files, this.files.map((f) => f.done), this.meter));
  }

  private armStallTimer(): void {
    this.clearStallTimer();
    if (!this.channel || !this.target) return;
    this.stallTimer = setTimeout(() => this.events.onStalled(), this.options.stallTimeoutMs);
  }

  private clearStallTimer(): void {
    if (this.stallTimer) clearTimeout(this.stallTimer);
    this.stallTimer = null;
  }
}
