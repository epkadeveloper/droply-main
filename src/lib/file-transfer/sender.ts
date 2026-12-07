import { bytesForChunks, chunkRange, encodeFrame, totalChunks } from "./chunks";
import type { TransferChannel } from "./channel";
import { parseMessage, receiverMessageSchema, type FileMeta, type Manifest, type ReceiverMessage, type SenderMessage } from "./messages";
import { SpeedMeter, buildProgress, type TransferProgress } from "./progress";

export type SenderFailure = "source_unreadable" | "protocol_error" | "receiver_failed";

export interface SenderEvents {
  onAccepted(): void;
  onProgress(progress: TransferProgress): void;
  onCompleted(): void;
  onCancelled(): void;
  onFailed(reason: SenderFailure): void;
  /** No confirmation from the receiver for too long. */
  onStalled(): void;
}

export interface SenderOptions {
  sessionId: string;
  /** Bytes allowed in the channel buffer before sending pauses. */
  highWaterMark?: number;
  /** Bytes allowed on the way to the receiver's storage before sending pauses. */
  windowBytes?: number;
  readBlockBytes?: number;
  stallTimeoutMs?: number;
}

const MIB = 1024 * 1024;

/**
 * Streams files with two levels of backpressure: the channel's bufferedAmount
 * (network) and an acknowledgement window (receiver storage). Only one read
 * block per transfer is held in memory, regardless of file size.
 */
export class FileSender {
  private readonly options: Required<SenderOptions>;
  private channel: TransferChannel | null = null;
  private manifest: Manifest | null = null;
  private acked: number[];
  private saved: boolean[];
  private inFlight = 0;
  private sentUpTo: number[];
  private accepted = false;
  private finished = false;
  /** Incremented on every attach/detach so stale loops stop. */
  private run = 0;
  private pumping = 0;
  private wake: (() => void) | null = null;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private unlisten: (() => void) | null = null;
  private readonly meter = new SpeedMeter();

  constructor(
    private readonly files: readonly File[],
    private readonly events: SenderEvents,
    options: SenderOptions,
  ) {
    this.options = {
      highWaterMark: 8 * MIB,
      windowBytes: 24 * MIB,
      readBlockBytes: 4 * MIB,
      stallTimeoutMs: 30_000,
      ...options,
    };
    this.acked = files.map(() => 0);
    this.sentUpTo = files.map(() => 0);
    this.saved = files.map(() => false);
  }

  get isFinished(): boolean {
    return this.finished;
  }

  /** The chunk size is fixed by the first connection so that resuming stays consistent. */
  attach(channel: TransferChannel, chunkSize: number): void {
    if (this.finished) return;
    this.detach();
    if (this.manifest && chunkSize < this.manifest.chunkSize) {
      this.fail("protocol_error");
      return;
    }
    this.manifest ??= {
      type: "manifest",
      sessionId: this.options.sessionId,
      chunkSize,
      files: this.files.map((file, index): FileMeta => ({
        id: `f${index}`,
        name: file.name || `file-${index + 1}`,
        size: file.size,
        type: file.type.slice(0, 255),
        lastModified: Math.max(0, Math.floor(file.lastModified)),
        totalChunks: totalChunks(file.size, chunkSize),
      })),
    };
    this.channel = channel;
    const run = this.run;
    const onMessage = (event: { data: unknown }) => {
      if (run !== this.run) return;
      const message = typeof event.data === "string" ? parseMessage(receiverMessageSchema, event.data) : null;
      if (!message) return this.fail("protocol_error");
      this.receive(message);
    };
    const onDrain = () => this.notify();
    channel.addEventListener("message", onMessage);
    channel.addEventListener("bufferedamountlow", onDrain);
    channel.bufferedAmountLowThreshold = Math.floor(this.options.highWaterMark / 4);
    this.unlisten = () => {
      channel.removeEventListener("message", onMessage);
      channel.removeEventListener("bufferedamountlow", onDrain);
    };
    this.post(this.manifest);
  }

  detach(): void {
    this.run += 1;
    this.unlisten?.();
    this.unlisten = null;
    this.channel = null;
    this.clearStallTimer();
    this.meter.reset();
    this.notify();
  }

  cancel(): void {
    if (this.finished) return;
    this.post({ type: "cancel" });
    this.finish();
  }

  private finish(): void {
    this.finished = true;
    this.detach();
  }

  private fail(reason: SenderFailure): void {
    if (this.finished) return;
    this.post({ type: "fail" });
    this.finish();
    this.events.onFailed(reason);
  }

  private post(message: SenderMessage): void {
    if (this.channel?.readyState === "open") this.channel.send(JSON.stringify(message));
  }

  private notify(): void {
    this.wake?.();
    this.wake = null;
  }

  private receive(message: ReceiverMessage): void {
    const manifest = this.manifest;
    if (!manifest) return;
    if (message.type === "cancel") {
      this.finish();
      this.events.onCancelled();
    } else if (message.type === "fail") {
      this.finish();
      this.events.onFailed("receiver_failed");
    } else if (message.type === "accept") {
      const valid =
        message.sessionId === manifest.sessionId &&
        message.next.length === manifest.files.length &&
        message.next.every((next, i) => next <= manifest.files[i]!.totalChunks);
      if (!valid || this.pumping === this.run) return this.fail("protocol_error");
      // The receiver is authoritative about what it has stored.
      this.acked = [...message.next];
      this.sentUpTo = [...message.next];
      this.saved = manifest.files.map(() => false);
      this.inFlight = 0;
      this.accepted = true;
      this.armStallTimer();
      this.events.onAccepted();
      this.report();
      this.pumping = this.run;
      void this.pump(this.run);
    } else {
      if (!this.accepted) return this.fail("protocol_error");
      this.armStallTimer();
      if (message.type === "ack") {
        const index = message.fileIndex;
        const file = manifest.files[index];
        const previous = this.acked[index];
        if (!file || previous === undefined || message.chunks < previous || message.chunks > this.sentUpTo[index]!) {
          return this.fail("protocol_error");
        }
        const bytes = (count: number) => bytesForChunks(count, file.size, manifest.chunkSize);
        this.inFlight = Math.max(0, this.inFlight - (bytes(message.chunks) - bytes(previous)));
        this.acked[index] = message.chunks;
        this.report();
        this.notify();
      } else if (message.type === "file-saved") {
        const file = manifest.files[message.fileIndex];
        if (!file || this.sentUpTo[message.fileIndex] !== file.totalChunks) return this.fail("protocol_error");
        this.acked[message.fileIndex] = file.totalChunks;
        this.saved[message.fileIndex] = true;
        this.report();
        if (this.saved.every(Boolean)) {
          this.post({ type: "complete" });
          this.finish();
          this.events.onCompleted();
        }
      }
    }
  }

  private report(): void {
    const manifest = this.manifest!;
    const files = manifest.files.map((file, i) => ({
      id: file.id,
      name: file.name,
      size: file.size,
      type: file.type,
      transferred: bytesForChunks(this.acked[i]!, file.size, manifest.chunkSize),
    }));
    this.meter.record(files.reduce((sum, file) => sum + file.transferred, 0));
    this.events.onProgress(buildProgress(files, this.saved, this.meter));
  }

  private armStallTimer(): void {
    this.clearStallTimer();
    this.stallTimer = setTimeout(() => this.events.onStalled(), this.options.stallTimeoutMs);
  }

  private clearStallTimer(): void {
    if (this.stallTimer) clearTimeout(this.stallTimer);
    this.stallTimer = null;
  }

  private async waitForCapacity(run: number): Promise<boolean> {
    while (run === this.run && this.channel) {
      if (this.channel.bufferedAmount <= this.options.highWaterMark && this.inFlight < this.options.windowBytes) {
        return true;
      }
      await new Promise<void>((resolve) => (this.wake = resolve));
    }
    return false;
  }

  private async pump(run: number): Promise<void> {
    const manifest = this.manifest!;
    const { chunkSize } = manifest;
    const chunksPerBlock = Math.max(1, Math.floor(this.options.readBlockBytes / chunkSize));
    try {
      for (let fileIndex = 0; fileIndex < manifest.files.length; fileIndex += 1) {
        const meta = manifest.files[fileIndex]!;
        const file = this.files[fileIndex]!;
        let index = this.sentUpTo[fileIndex]!;
        while (index < meta.totalChunks) {
          const blockStart = index * chunkSize;
          const blockEnd = Math.min(meta.size, blockStart + chunksPerBlock * chunkSize);
          let block: ArrayBuffer;
          try {
            block = await file.slice(blockStart, blockEnd).arrayBuffer();
          } catch {
            if (run === this.run) this.fail("source_unreadable");
            return;
          }
          if (run !== this.run) return;
          if (block.byteLength !== blockEnd - blockStart) return this.fail("source_unreadable");
          while (index < meta.totalChunks && index * chunkSize < blockEnd) {
            if (!(await this.waitForCapacity(run))) return;
            const { start, end } = chunkRange(index, meta.size, chunkSize);
            const payload = new Uint8Array(block, start - blockStart, end - start);
            this.channel!.send(encodeFrame(fileIndex, index, payload));
            this.inFlight += payload.byteLength;
            index += 1;
            this.sentUpTo[fileIndex] = index;
          }
        }
        if (!(await this.waitForCapacity(run))) return;
        this.post({ type: "file-end", fileIndex });
      }
    } catch {
      // send() throws if the channel closed underneath us; the owner handles reconnection.
    }
  }
}
