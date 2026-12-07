/** Behaviour shared by the sender and receiver sessions. */
import type { RuntimeConfig } from "@/config/runtime";
import type { TransferProgress } from "@/lib/file-transfer/progress";
import { createSignalingSocket, request, SignalingError, type SignalingSocket } from "@/lib/signaling/client";
import { keepScreenAwake } from "@/lib/utils/browser";
import { appError, fromSignalingError, type AppError } from "@/lib/utils/errors";
import { ObservableState } from "@/lib/utils/store";
import { PeerLink, type LinkEvents } from "@/lib/webrtc/link";
import type { ConnectionRoute, OpenConnection } from "@/lib/webrtc/peer";
import { verificationCode } from "@/lib/security/verification";
import type { Role, RoomClosedReason } from "../../../shared/protocol";

export type ConnectionStatus = "preparing" | "finding" | "connecting" | "direct" | "relay" | "connected" | "failed" | "closed";

export interface SessionState {
  connection: ConnectionStatus;
  peerDevice: string | null;
  verification: string | null;
  progress: TransferProgress | null;
  signalingOnline: boolean;
  /** Set when automatic reconnection gave up but a manual retry is possible. */
  canRetry: boolean;
  error: AppError | null;
}

export const initialSessionState: SessionState = {
  connection: "preparing",
  peerDevice: null,
  verification: null,
  progress: null,
  signalingOnline: false,
  canRetry: false,
  error: null,
};

const CONNECT_FAILURE_LIMIT = 4;
/** Longest wait for the other device to receive a final message and hang up. */
const GOODBYE_TIMEOUT_MS = 8000;

export abstract class Session<S extends SessionState> extends ObservableState<S> {
  protected readonly socket: SignalingSocket;
  protected readonly link: PeerLink;
  protected token: string | null = null;
  protected roomId: string | null = null;
  protected ended = false;
  /** True once the signaling room no longer exists. */
  private roomGone: RoomClosedReason | null = null;
  private releaseWakeLock: (() => void) | null = null;
  private connectFailures = 0;
  private opened = false;

  constructor(
    protected readonly role: Role,
    protected readonly config: RuntimeConfig,
    initial: S,
  ) {
    super(initial);
    this.socket = createSignalingSocket(config.signalingUrl);
    this.link = new PeerLink(
      role,
      (signal) => {
        // A lost signal only fails this attempt; the link retries.
        if (this.socket.connected) this.socket.emit("signal", signal, () => undefined);
      },
      this.linkEvents(),
    );
  }

  /** Establishes the room (create or join) after the first connection. */
  protected abstract enter(): Promise<void>;
  protected abstract onChannel(connection: OpenConnection): void;
  /** Stop using the current channel. */
  protected abstract onChannelLost(): void;
  protected abstract isTransferActive(): boolean;
  protected abstract showInterrupted(): void;
  protected abstract showFailure(error: AppError): void;

  start(): void {
    this.socket.on("connect", () => {
      this.connectFailures = 0;
      this.patch({ signalingOnline: true } as Partial<S>);
      if (this.token && this.roomId) void this.resume();
      else if (!this.opened) {
        this.opened = true;
        this.enter().catch((error: unknown) => this.failFrom(error));
      }
    });
    this.socket.on("connect_error", () => {
      this.connectFailures += 1;
      if (!this.opened && this.connectFailures >= CONNECT_FAILURE_LIMIT) {
        this.end(appError(navigator.onLine ? "signaling_unavailable" : "network_offline"));
      }
    });
    this.socket.on("disconnect", () => {
      this.patch({ signalingOnline: false } as Partial<S>);
      // Before authorisation there is nothing to resume with.
      if (!this.ended && this.opened && !this.token) this.end(appError("signaling_unavailable"));
    });
    this.socket.on("peer:ready", ({ iceServers, peerDevice }) => {
      this.patch({ peerDevice, canRetry: false, error: null } as Partial<S>);
      this.link.ready(iceServers);
    });
    this.socket.on("signal", (signal) => this.link.signal(signal));
    this.socket.on("room:closed", ({ reason }) => this.handleRoomClosed(reason));
    this.socket.connect();
  }

  retry(): void {
    if (this.ended || !this.getSnapshot().canRetry) return;
    this.patch({ canRetry: false, error: null } as Partial<S>);
    if (!this.socket.connected) this.socket.connect();
    this.link.retry();
  }

  /** Releases every resource. Safe to call more than once. */
  destroy(): void {
    this.shutdown(true);
  }

  protected shutdown(leaveRoom: boolean): void {
    this.ended = true;
    this.setAwake(false);
    this.link.close();
    this.socket.removeAllListeners();
    if (leaveRoom && this.socket.connected && !this.roomGone) {
      // Disconnect once the server has processed the departure.
      const socket = this.socket;
      const fallback = setTimeout(() => socket.disconnect(), 1000);
      socket.emit("room:leave", () => {
        clearTimeout(fallback);
        socket.disconnect();
      });
    } else {
      this.socket.disconnect();
    }
  }

  /**
   * A cancel or fail message can be queued behind megabytes of file data, and
   * closing now would discard it. Stay connected until the other device, having
   * read it, closes the channel.
   */
  protected shutdownAfterPeer(): void {
    this.ended = true;
    this.setAwake(false);
    this.socket.removeAllListeners();
    const deadline = Date.now() + GOODBYE_TIMEOUT_MS;
    const check = () => {
      if (this.link.isOpen && Date.now() < deadline) setTimeout(check, 100);
      else this.shutdown(true);
    };
    check();
  }

  protected setAwake(active: boolean): void {
    if (active) this.releaseWakeLock ??= keepScreenAwake();
    else {
      this.releaseWakeLock?.();
      this.releaseWakeLock = null;
    }
  }

  protected end(error: AppError): void {
    if (this.ended) return;
    this.shutdownAfterPeer();
    this.patch({ connection: "failed", canRetry: false } as Partial<S>);
    this.showFailure(error);
  }

  protected failFrom(error: unknown): void {
    if (this.ended) return;
    if (error instanceof SignalingError) {
      this.end(error.code === "timeout" ? appError("signaling_unavailable") : fromSignalingError(error.code));
    } else {
      this.end(appError("unknown"));
    }
  }

  private async resume(): Promise<void> {
    try {
      await request<{ expiresAt: number }>((ack) =>
        this.socket.emit("room:resume", { roomId: this.roomId!, role: this.role, token: this.token! }, ack),
      );
    } catch (error) {
      if (error instanceof SignalingError && (error.code === "room_not_found" || error.code === "room_expired")) {
        this.handleRoomClosed("expired");
      }
    }
  }

  private handleRoomClosed(reason: RoomClosedReason): void {
    this.roomGone = reason;
    // An open data channel does not depend on the room any more.
    if (!this.ended && !this.link.isOpen) this.end(this.closedError(reason));
  }

  private closedError(reason: RoomClosedReason): AppError {
    if (reason === "expired") return appError("room_expired");
    return appError(this.role === "host" ? "receiver_disconnected" : "sender_disconnected");
  }

  private linkEvents(): LinkEvents {
    return {
      onConnecting: () => this.patch({ connection: "connecting", canRetry: false } as Partial<S>),
      onOpen: (connection) => {
        this.patch({ connection: "connected", error: null, canRetry: false } as Partial<S>);
        void verificationCode(connection.localSdp, connection.remoteSdp).then((verification) => {
          if (!this.ended) this.patch({ verification } as Partial<S>);
        });
        this.onChannel(connection);
      },
      onRoute: (route: ConnectionRoute) => this.patch({ connection: route } as Partial<S>),
      onDown: () => {
        if (this.ended) return;
        this.onChannelLost();
        if (!this.isTransferActive()) {
          // The other side closed after finishing: nothing to recover.
          this.link.close();
          this.setAwake(false);
          this.patch({ connection: "closed" } as Partial<S>);
          return;
        }
        if (this.roomGone) return this.end(this.closedError(this.roomGone));
        this.patch({ connection: "finding", verification: null } as Partial<S>);
        this.showInterrupted();
      },
      onGiveUp: (hasRelay) => {
        this.patch({
          connection: "failed",
          canRetry: true,
          error: appError(hasRelay ? "connection_failed" : "connection_failed_no_relay"),
        } as Partial<S>);
      },
    };
  }
}
