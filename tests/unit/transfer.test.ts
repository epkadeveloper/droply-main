import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TransferProgress } from "@/lib/file-transfer/progress";
import { FileReceiver, type ReceiverEvents } from "@/lib/file-transfer/receiver";
import { FileSender, type SenderEvents, type SenderOptions } from "@/lib/file-transfer/sender";
import { channelPair } from "../helpers/fakeChannel";
import { recordingTarget } from "../helpers/memoryTarget";

const CHUNK = 1024;
const data = [new Uint8Array(randomBytes(100_000)), new Uint8Array(0), new Uint8Array(randomBytes(CHUNK * 3))];
const names = ["big.bin", "empty.txt", "../exact.bin"];
const files = () => data.map((bytes, i) => new File([bytes], names[i]!));

function setup(target = recordingTarget(), options: Partial<SenderOptions> = {}) {
  const sent: TransferProgress[] = [];
  const senderEvents = {
    onAccepted: vi.fn(),
    onProgress: vi.fn((p: TransferProgress) => void sent.push(p)),
    onCompleted: vi.fn(),
    onCancelled: vi.fn(),
    onFailed: vi.fn(),
    onStalled: vi.fn(),
  } satisfies SenderEvents;
  const receiverEvents = {
    onOffer: vi.fn(),
    onProgress: vi.fn(),
    onFile: vi.fn(),
    onCompleted: vi.fn(),
    onSenderConfirmed: vi.fn(),
    onCancelled: vi.fn(),
    onFailed: vi.fn(),
    onStalled: vi.fn(),
  } satisfies ReceiverEvents;
  const sender = new FileSender(files(), senderEvents, {
    sessionId: "session-0123456789",
    highWaterMark: 8 * CHUNK,
    windowBytes: 16 * CHUNK,
    readBlockBytes: 4 * CHUNK,
    ...options,
  });
  const receiver = new FileReceiver(receiverEvents, { ackEveryBytes: 4 * CHUNK });
  const connect = () => {
    const [a, b] = channelPair();
    receiver.attach(b);
    sender.attach(a, CHUNK);
    return [a, b] as const;
  };
  return { sender, receiver, senderEvents, receiverEvents, connect, target, sent };
}

const until = (check: () => void) => vi.waitFor(check, { timeout: 3000, interval: 5 });
afterEach(() => vi.useRealTimers());

describe("transfer engine", () => {
  it("sends nothing until the receiver accepts", async () => {
    const t = setup();
    const [a] = t.connect();
    const send = vi.spyOn(a, "send");
    await until(() => expect(t.receiverEvents.onOffer).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(send).not.toHaveBeenCalled();
    expect(t.receiverEvents.onOffer.mock.calls[0]![0].map((f: { name: string }) => f.name)).toEqual(["big.bin", "empty.txt", "_exact.bin"]);
    t.sender.cancel();
  });

  it("transfers multiple files byte for byte, including an empty one", async () => {
    const t = setup();
    const [a] = t.connect();
    await until(() => expect(t.receiverEvents.onOffer).toHaveBeenCalled());
    t.receiver.accept(t.target.target);
    await until(() => expect(t.senderEvents.onCompleted).toHaveBeenCalledOnce());
    await until(() => expect(t.receiverEvents.onSenderConfirmed).toHaveBeenCalled());
    expect(t.receiverEvents.onCompleted).toHaveBeenCalledOnce();
    for (let i = 0; i < data.length; i += 1) expect(await t.target.bytes(i)).toEqual(data[i]);
    expect(t.sent.at(-1)!.percent).toBe(100);
    const confirmed = t.sent.map((p) => p.transferredBytes);
    expect(confirmed).toEqual([...confirmed].sort((x, y) => x - y));
    // Backpressure: never more than the high-water mark plus one frame and a control message.
    expect(a.maxBuffered).toBeLessThanOrEqual(10 * CHUNK);
  });

  it("limits data in flight when storage is slow", async () => {
    const t = setup(recordingTarget({ writeDelayMs: 3 }));
    const [a] = t.connect();
    let framesSent = 0;
    a.filter = (message) => {
      if (typeof message !== "string") framesSent += 1;
      return true;
    };
    await until(() => expect(t.receiverEvents.onOffer).toHaveBeenCalled());
    t.receiver.accept(t.target.target);
    await new Promise((r) => setTimeout(r, 20));
    const stored = t.sent.at(-1)!.transferredBytes / CHUNK;
    expect(framesSent - stored).toBeLessThanOrEqual(21);
    await until(() => expect(t.senderEvents.onCompleted).toHaveBeenCalled());
  });

  it("resumes from the stored chunks after the connection drops", async () => {
    const t = setup();
    const [a] = t.connect();
    let frames = 0;
    a.filter = (message) => typeof message === "string" || ++frames <= 30;
    await until(() => expect(t.receiverEvents.onOffer).toHaveBeenCalled());
    t.receiver.accept(t.target.target);
    await until(() => expect(a.readyState).toBe("closed"));
    t.sender.detach();
    t.receiver.detach();

    const [second] = t.connect();
    const indexes: number[] = [];
    second.filter = (message) => {
      if (typeof message !== "string") indexes.push(new DataView(message).getUint32(4));
      return true;
    };
    await until(() => expect(t.senderEvents.onCompleted).toHaveBeenCalled());
    expect(indexes[0]).toBeGreaterThan(0); // did not start over
    expect(indexes[0]).toBeLessThanOrEqual(30);
    expect(t.receiverEvents.onOffer).toHaveBeenCalledOnce(); // no second prompt
    for (let i = 0; i < data.length; i += 1) expect(await t.target.bytes(i)).toEqual(data[i]);
  });

  it("completes even if the last confirmation was lost", async () => {
    const t = setup();
    const [, b] = t.connect();
    let saved = 0;
    b.filter = (message) => !(typeof message === "string" && message.includes("file-saved") && ++saved === 3);
    await until(() => expect(t.receiverEvents.onOffer).toHaveBeenCalled());
    t.receiver.accept(t.target.target);
    await until(() => expect(b.readyState).toBe("closed"));
    t.sender.detach();
    t.receiver.detach();
    t.connect();
    await until(() => expect(t.senderEvents.onCompleted).toHaveBeenCalled());
    expect(t.target.log.finalized).toEqual([0, 1, 2]); // nothing written twice
  });

  it("cancels from the receiver and removes partial files", async () => {
    const t = setup(recordingTarget({ writeDelayMs: 2 }));
    t.connect();
    await until(() => expect(t.receiverEvents.onOffer).toHaveBeenCalled());
    t.receiver.accept(t.target.target);
    await until(() => expect(t.sent.at(-1)!.transferredBytes).toBeGreaterThan(0));
    await t.receiver.dispose();
    expect(t.target.log.aborted).toContain(0);
    expect(t.target.log.disposed).toBe(true);
  });

  it("notifies the other side on cancel", async () => {
    const t = setup();
    t.connect();
    await until(() => expect(t.receiverEvents.onOffer).toHaveBeenCalled());
    t.sender.cancel();
    await until(() => expect(t.receiverEvents.onCancelled).toHaveBeenCalled());
  });

  it("reports a full disk and tells the sender", async () => {
    const t = setup(recordingTarget({ failWrite: new DOMException("full", "QuotaExceededError") }));
    t.connect();
    await until(() => expect(t.receiverEvents.onOffer).toHaveBeenCalled());
    t.receiver.accept(t.target.target);
    await until(() => expect(t.receiverEvents.onFailed).toHaveBeenCalledWith("storage_full"));
    await until(() => expect(t.senderEvents.onFailed).toHaveBeenCalledWith("receiver_failed"));
  });

  it("rejects data that was never accepted", async () => {
    const t = setup();
    const [a] = t.connect();
    await until(() => expect(t.receiverEvents.onOffer).toHaveBeenCalled());
    const frame = new ArrayBuffer(9);
    new DataView(frame).setUint8(0, 1);
    a.send(frame);
    await until(() => expect(t.receiverEvents.onFailed).toHaveBeenCalledWith("protocol_error"));
  });

  it("rejects an impossible acknowledgement", async () => {
    const t = setup();
    const [, b] = t.connect();
    b.send(JSON.stringify({ type: "accept", sessionId: "session-0123456789", next: [999999, 0, 0] }));
    await until(() => expect(t.senderEvents.onFailed).toHaveBeenCalledWith("protocol_error"));
  });

  it("reports a stall when the receiver goes quiet", async () => {
    const t = setup(undefined, { stallTimeoutMs: 40 });
    const [, b] = t.connect();
    t.receiver.detach(); // accepts, then ignores everything it is sent
    b.send(JSON.stringify({ type: "accept", sessionId: "session-0123456789", next: [0, 0, 0] }));
    await until(() => expect(t.senderEvents.onStalled).toHaveBeenCalled());
    t.sender.cancel();
  });
});
