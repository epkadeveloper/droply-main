import { afterEach, describe, expect, it, vi } from "vitest";
import { Peer } from "@/lib/webrtc/peer";

class StubChannel extends EventTarget {
  readyState = "connecting";
  binaryType = "blob";
  label = "droply-files";
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor() {
    super();
    this.addEventListener("message", (event) => this.onmessage?.(event as MessageEvent));
  }
  open() {
    this.readyState = "open";
    this.onopen?.();
  }
  receive(data: string) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
  close() {
    this.readyState = "closed";
  }
}

/** setRemoteDescription stays pending until finishRemote() is called. */
class StubConnection {
  static last: StubConnection;
  channel = new StubChannel();
  localDescription: { sdp: string } | null = null;
  remoteDescription: { sdp: string } | null = null;
  sctp = { maxMessageSize: 262144 };
  connectionState = "new";
  onicecandidate = null;
  onconnectionstatechange = null;
  ondatachannel = null;
  finishRemote: () => void = () => undefined;
  constructor() {
    StubConnection.last = this;
  }
  createDataChannel() {
    return this.channel;
  }
  async createOffer() {
    return {};
  }
  async setLocalDescription() {
    this.localDescription = { sdp: "local" };
  }
  setRemoteDescription(description: { sdp: string }) {
    return new Promise<void>((resolve) => {
      this.finishRemote = () => {
        this.remoteDescription = description;
        resolve();
      };
    });
  }
  async getStats() {
    return new Map();
  }
  close() {}
}

afterEach(() => vi.unstubAllGlobals());

describe("peer connection", () => {
  it("waits for the remote description when the channel opens first, keeping early messages", async () => {
    vi.stubGlobal("RTCPeerConnection", StubConnection);
    const received: unknown[] = [];
    const onOpen = vi.fn(({ channel }: { channel: EventTarget }) =>
      channel.addEventListener("message", (event) => received.push((event as MessageEvent).data)),
    );
    const peer = new Peer([], 1, () => undefined, { onOpen, onRoute: vi.fn(), onDown: vi.fn() });
    await peer.offer();
    const stub = StubConnection.last;
    const answered = peer.handle({ kind: "answer", generation: 1, sdp: "remote" });

    stub.channel.open();
    stub.channel.receive("first");
    expect(onOpen).not.toHaveBeenCalled();

    stub.finishRemote();
    await answered;
    stub.channel.receive("second");
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onOpen.mock.calls[0]![0]).toMatchObject({ remoteSdp: "remote", maxMessageSize: 262144 });
    expect(received).toEqual(["first", "second"]);
    peer.close();
  });
});
