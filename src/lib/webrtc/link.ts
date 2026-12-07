/**
 * Keeps the two devices connected: reacts to signaling, creates Peer attempts
 * and renegotiates after failures. The host always makes the offer.
 */
import type { IceServerConfig, Role, Signal } from "../../../shared/protocol";
import { Peer, type ConnectionRoute, type OpenConnection } from "./peer";

export const MAX_ATTEMPTS = 4;
/** The guest waits longer so the host's own retry normally arrives first. */
const RETRY_DELAY_MS: Record<Role, number> = { host: 1500, guest: 6000 };
const OFFER_TIMEOUT_MS = 45_000;

export interface LinkEvents {
  onConnecting(): void;
  onOpen(connection: OpenConnection): void;
  onRoute(route: ConnectionRoute): void;
  /** The open channel or the current attempt was lost; recovery may follow. */
  onDown(): void;
  /** Automatic attempts are exhausted. retry() starts again. */
  onGiveUp(hasRelay: boolean): void;
}

export class PeerLink {
  private peer: Peer | null = null;
  private iceServers: IceServerConfig[] | null = null;
  private generation = 0;
  private attempts = 0;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<void> = Promise.resolve();
  private early: Extract<Signal, { kind: "ice" }>[] = [];

  constructor(
    private readonly role: Role,
    private readonly sendSignal: (signal: Signal) => void,
    private readonly events: LinkEvents,
  ) {}

  get isOpen(): boolean {
    return this.peer?.isOpen ?? false;
  }

  /** Signaling reports both members present. A healthy connection is left alone. */
  ready(iceServers: IceServerConfig[]): void {
    if (this.closed) return;
    this.iceServers = iceServers;
    if (this.isOpen) return;
    this.attempts = 0;
    if (this.role === "host") this.negotiate();
    else this.awaitOffer();
  }

  signal(signal: Signal): void {
    // Applied one at a time so descriptions and candidates stay in order.
    this.chain = this.chain.then(() => this.apply(signal)).catch(() => this.peer?.fail());
  }

  /** Drops the current connection and starts recovery (used when a transfer stalls). */
  reset(): void {
    this.peer?.fail();
  }

  retry(): void {
    if (this.closed) return;
    this.attempts = 0;
    this.requestNegotiation();
  }

  close(): void {
    this.closed = true;
    this.clearTimer();
    this.peer?.close();
    this.peer = null;
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async apply(signal: Signal): Promise<void> {
    if (this.closed || !this.iceServers) return;
    if (signal.kind === "restart") {
      if (this.role === "host") this.negotiate();
      return;
    }
    if (this.role === "guest" && signal.kind === "offer" && signal.generation > this.generation) {
      this.clearTimer();
      this.generation = signal.generation;
      const peer = this.createPeer();
      this.events.onConnecting();
      await peer.handle(signal);
      for (const candidate of this.early.splice(0)) await peer.handle(candidate);
      return;
    }
    if (signal.kind === "ice" && signal.generation > this.generation) {
      if (this.early.length < 64) this.early.push(signal);
      return;
    }
    await this.peer?.handle(signal);
  }

  private createPeer(): Peer {
    const previous = this.peer;
    if (previous) {
      const wasOpen = previous.isOpen;
      previous.close();
      if (wasOpen) this.events.onDown();
    }
    const peer = new Peer(this.iceServers!, this.generation, this.sendSignal, {
      onOpen: (connection) => {
        this.attempts = 0;
        this.events.onOpen(connection);
      },
      onRoute: (route) => this.events.onRoute(route),
      onDown: () => this.handleDown(),
    });
    this.peer = peer;
    return peer;
  }

  private negotiate(): void {
    if (this.closed || !this.iceServers) return;
    this.clearTimer();
    this.attempts += 1;
    this.generation += 1;
    const peer = this.createPeer();
    this.events.onConnecting();
    peer.offer().catch(() => peer.fail());
  }

  private requestNegotiation(): void {
    if (this.role === "host") {
      this.negotiate();
    } else {
      this.attempts += 1;
      this.sendSignal({ kind: "restart" });
      this.events.onConnecting();
      this.awaitOffer();
    }
  }

  private awaitOffer(): void {
    this.clearTimer();
    this.timer = setTimeout(() => this.handleDown(), OFFER_TIMEOUT_MS);
  }

  private handleDown(): void {
    if (this.closed) return;
    this.clearTimer();
    this.events.onDown();
    if (this.closed) return;
    if (this.attempts >= MAX_ATTEMPTS) {
      const hasRelay = this.iceServers?.some((s) => s.urls.some((url) => /^turns?:/i.test(url))) ?? false;
      this.events.onGiveUp(hasRelay);
      return;
    }
    this.timer = setTimeout(() => this.requestNegotiation(), RETRY_DELAY_MS[this.role]);
  }
}
