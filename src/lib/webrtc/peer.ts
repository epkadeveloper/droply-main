/** One RTCPeerConnection and its data channel, for a single negotiation attempt. */
import type { IceServerConfig, Signal } from "../../../shared/protocol";

export const CHANNEL_LABEL = "droply-files";
const CONNECT_TIMEOUT_MS = 30_000;
/** "disconnected" often heals by itself; wait before giving up. */
const DISCONNECT_GRACE_MS = 8000;

export type ConnectionRoute = "direct" | "relay";

export interface OpenConnection {
  channel: RTCDataChannel;
  maxMessageSize: number | null;
  localSdp: string;
  remoteSdp: string;
}

export interface PeerEvents {
  onOpen(connection: OpenConnection): void;
  onRoute(route: ConnectionRoute): void;
  /** The attempt is over. Fired at most once. */
  onDown(): void;
}

type NegotiationSignal = Exclude<Signal, { kind: "restart" }>;

export async function detectRoute(pc: RTCPeerConnection): Promise<ConnectionRoute | null> {
  const stats = await pc.getStats();
  const byId = new Map<string, Record<string, unknown>>();
  stats.forEach((report: Record<string, unknown>) => byId.set(String(report.id), report));
  const reports = [...byId.values()];
  const transport = reports.find((r) => r.type === "transport" && r.selectedCandidatePairId);
  const pair = transport
    ? byId.get(String(transport.selectedCandidatePairId))
    : // Firefox marks the active pair with `selected` instead.
      reports.find((r) => r.type === "candidate-pair" && (r.selected || (r.nominated && r.state === "succeeded")));
  if (!pair) return null;
  const types = [pair.localCandidateId, pair.remoteCandidateId].map((id) => byId.get(String(id))?.candidateType);
  return types.includes("relay") ? "relay" : "direct";
}

export class Peer {
  private readonly pc: RTCPeerConnection;
  private channel: RTCDataChannel | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  /** True once both session descriptions have been applied. */
  private described = false;
  private announced = false;
  /** Messages that arrived before the owner was told the channel is open. */
  private early: unknown[] = [];
  private down = false;
  private connectTimer: ReturnType<typeof setTimeout> | null;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    iceServers: IceServerConfig[],
    readonly generation: number,
    private readonly sendSignal: (signal: NegotiationSignal) => void,
    private readonly events: PeerEvents,
  ) {
    this.pc = new RTCPeerConnection({ iceServers });
    this.connectTimer = setTimeout(() => this.fail(), CONNECT_TIMEOUT_MS);
    this.pc.onicecandidate = ({ candidate }) => {
      const json = candidate?.toJSON();
      if (json?.candidate === undefined) return;
      this.sendSignal({
        kind: "ice",
        generation,
        candidate: {
          candidate: json.candidate,
          sdpMid: json.sdpMid,
          sdpMLineIndex: json.sdpMLineIndex,
          usernameFragment: json.usernameFragment,
        },
      });
    };
    this.pc.onconnectionstatechange = () => {
      const state = this.pc.connectionState;
      if (this.disconnectTimer) clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
      if (state === "failed" || state === "closed") this.fail();
      else if (state === "disconnected") this.disconnectTimer = setTimeout(() => this.fail(), DISCONNECT_GRACE_MS);
      else if (state === "connected") void this.reportRoute();
    };
    this.pc.ondatachannel = ({ channel }) => {
      if (channel.label === CHANNEL_LABEL && !this.channel) this.useChannel(channel);
      else channel.close();
    };
  }

  /** Host side: create the channel and send the offer. */
  async offer(): Promise<void> {
    this.useChannel(this.pc.createDataChannel(CHANNEL_LABEL, { ordered: true })); // reliable by default
    await this.pc.setLocalDescription(await this.pc.createOffer());
    this.sendSignal({ kind: "offer", generation: this.generation, sdp: this.pc.localDescription!.sdp });
  }

  async handle(signal: NegotiationSignal): Promise<void> {
    if (this.down || signal.generation !== this.generation) return;
    if (signal.kind === "ice") {
      if (this.pc.remoteDescription) await this.pc.addIceCandidate(signal.candidate).catch(() => undefined);
      else this.pendingCandidates.push(signal.candidate);
      return;
    }
    await this.pc.setRemoteDescription({ type: signal.kind, sdp: signal.sdp });
    for (const candidate of this.pendingCandidates.splice(0)) {
      await this.pc.addIceCandidate(candidate).catch(() => undefined);
    }
    if (signal.kind === "offer") {
      await this.pc.setLocalDescription(await this.pc.createAnswer());
      this.sendSignal({ kind: "answer", generation: this.generation, sdp: this.pc.localDescription!.sdp });
    }
    this.described = true;
    this.announce();
  }

  get isOpen(): boolean {
    return !this.down && this.channel?.readyState === "open";
  }

  /** Closes without reporting onDown. */
  close(): void {
    this.down = true;
    this.clearTimers();
    this.pc.onicecandidate = null;
    this.pc.onconnectionstatechange = null;
    this.pc.ondatachannel = null;
    if (this.channel) {
      this.channel.onopen = null;
      this.channel.onclose = null;
      this.channel.onmessage = null;
      this.channel.close();
    }
    this.pc.close();
  }

  fail(): void {
    if (this.down) return;
    this.close();
    this.events.onDown();
  }

  private clearTimers(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    if (this.disconnectTimer) clearTimeout(this.disconnectTimer);
    this.connectTimer = null;
    this.disconnectTimer = null;
  }

  private useChannel(channel: RTCDataChannel): void {
    this.channel = channel;
    channel.binaryType = "arraybuffer";
    channel.onclose = () => this.fail();
    channel.onopen = () => this.announce();
    channel.onmessage = ({ data }) => {
      if (!this.announced) this.early.push(data);
    };
  }

  /**
   * Reports the open channel. A browser can open the channel before the promise
   * from setRemoteDescription resolves, so both conditions are required.
   */
  private announce(): void {
    const channel = this.channel;
    if (this.down || this.announced || !this.described || channel?.readyState !== "open") return;
    this.announced = true;
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
    this.events.onOpen({
      channel,
      maxMessageSize: this.pc.sctp?.maxMessageSize ?? null,
      localSdp: this.pc.localDescription!.sdp,
      remoteSdp: this.pc.remoteDescription!.sdp,
    });
    // Replay, in order, whatever arrived before the owner started listening.
    for (const data of this.early.splice(0)) channel.dispatchEvent(new MessageEvent("message", { data }));
    void this.reportRoute();
  }

  private async reportRoute(): Promise<void> {
    const route = await detectRoute(this.pc).catch(() => null);
    if (route && !this.down) this.events.onRoute(route);
  }
}
