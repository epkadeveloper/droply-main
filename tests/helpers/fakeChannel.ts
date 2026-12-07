import type { TransferChannel } from "@/lib/file-transfer/channel";

type Listener = (event: { data: unknown }) => void;

/** In-memory stand-in for an ordered, reliable RTCDataChannel. */
export class FakeChannel implements TransferChannel {
  readyState = "open";
  bufferedAmount = 0;
  bufferedAmountLowThreshold = 0;
  maxBuffered = 0;
  peer!: FakeChannel;
  /** Return false to cut the connection instead of delivering a message. */
  filter: (data: string | ArrayBuffer) => boolean = () => true;
  private readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string | ArrayBuffer): void {
    if (this.readyState !== "open") throw new Error("closed");
    if (!this.filter(data)) return this.close();
    const size = typeof data === "string" ? data.length : data.byteLength;
    this.bufferedAmount += size;
    this.maxBuffered = Math.max(this.maxBuffered, this.bufferedAmount);
    setImmediate(() => {
      const before = this.bufferedAmount;
      this.bufferedAmount -= size;
      if (before > this.bufferedAmountLowThreshold && this.bufferedAmount <= this.bufferedAmountLowThreshold) {
        this.emit("bufferedamountlow", { data: null });
      }
      if (this.peer.readyState === "open") this.peer.emit("message", { data });
    });
  }

  close(): void {
    this.readyState = "closed";
    this.peer.readyState = "closed";
  }

  private emit(type: string, event: { data: unknown }): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }
}

export function channelPair(): [FakeChannel, FakeChannel] {
  const a = new FakeChannel();
  const b = new FakeChannel();
  a.peer = b;
  b.peer = a;
  return [a, b];
}
