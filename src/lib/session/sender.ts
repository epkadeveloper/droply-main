import type { RuntimeConfig } from "@/config/runtime";
import { negotiateChunkSize } from "@/lib/file-transfer/chunks";
import { FileSender } from "@/lib/file-transfer/sender";
import { request } from "@/lib/signaling/client";
import { deviceLabel, randomId } from "@/lib/utils/browser";
import { appError, type AppError } from "@/lib/utils/errors";
import type { OpenConnection } from "@/lib/webrtc/peer";
import type { RoomCreated } from "../../../shared/protocol";
import { Session, initialSessionState, type SessionState } from "./base";

export type SenderPhase =
  | "creating"
  | "waiting"
  | "request"
  | "connecting"
  | "awaiting-accept"
  | "transferring"
  | "interrupted"
  | "completed"
  | "cancelled"
  | "failed";

export interface ShareRoom {
  code: string;
  url: string;
  expiresAt: number;
}

export interface SenderState extends SessionState {
  phase: SenderPhase;
  room: ShareRoom | null;
  request: { requestId: string; device: string } | null;
}

export const initialSenderState: SenderState = { ...initialSessionState, phase: "creating", room: null, request: null };

export class SenderSession extends Session<SenderState> {
  private readonly sender: FileSender;
  private accepted = false;

  constructor(
    files: readonly File[],
    config: RuntimeConfig,
    private readonly appUrl: string,
  ) {
    super("host", config, initialSenderState);
    this.sender = new FileSender(
      files,
      {
        onAccepted: () => {
          this.accepted = true;
          this.setAwake(true);
          this.patch({ phase: "transferring", error: null });
        },
        onProgress: (progress) => this.patch({ progress }),
        onCompleted: () => {
          this.patch({ phase: "completed" });
          this.setAwake(false);
          // Give the final message time to leave before closing the connection.
          setTimeout(() => this.finishQuietly(), 3000);
        },
        onCancelled: () => this.cancelledByPeer(),
        onFailed: (reason) =>
          this.end(appError(reason === "source_unreadable" ? "source_unreadable" : reason === "receiver_failed" ? "peer_failed" : "protocol_error")),
        onStalled: () => this.link.reset(),
      },
      { sessionId: randomId() },
    );
  }

  override start(): void {
    this.socket.on("join:request", (incoming) => {
      this.patch({ request: incoming, phase: "request", connection: "preparing" });
    });
    this.socket.on("join:cancelled", ({ requestId }) => {
      if (this.getSnapshot().request?.requestId === requestId) this.patch({ request: null, phase: "waiting" });
    });
    this.socket.on("peer:disconnected", () => {
      if (!this.link.isOpen) this.patch({ connection: "finding" });
    });
    super.start();
  }

  async decide(accept: boolean): Promise<void> {
    const pending = this.getSnapshot().request;
    if (!pending || this.ended) return;
    this.patch({ request: null, phase: accept ? "connecting" : "waiting", connection: accept ? "finding" : "preparing" });
    try {
      await request<null>((ack) =>
        this.socket.emit("room:decision", { requestId: pending.requestId, accept }, ack),
      );
    } catch {
      // The receiver went away before the answer arrived.
      if (!this.ended && !this.link.isOpen) this.patch({ phase: "waiting", connection: "preparing" });
    }
  }

  cancel(): void {
    if (this.ended || this.getSnapshot().phase === "completed") return;
    this.sender.cancel();
    this.showCancelled();
    this.shutdownAfterPeer();
  }

  override destroy(): void {
    this.sender.cancel();
    super.destroy();
  }

  protected async enter(): Promise<void> {
    const room = await request<RoomCreated>((ack) =>
      this.socket.emit("room:create", { device: deviceLabel() }, ack),
    );
    if (this.ended) return;
    this.roomId = room.roomId;
    this.token = room.token;
    this.patch({
      phase: "waiting",
      room: { code: room.code, url: `${this.appUrl}/share/${room.roomId}`, expiresAt: room.expiresAt },
    });
  }

  protected onChannel(connection: OpenConnection): void {
    if (!this.accepted) this.patch({ phase: "awaiting-accept" });
    this.sender.attach(connection.channel, negotiateChunkSize(this.config.chunkSizeBytes, connection.maxMessageSize));
  }

  protected onChannelLost(): void {
    this.sender.detach();
  }

  protected isTransferActive(): boolean {
    return !this.sender.isFinished;
  }

  protected showInterrupted(): void {
    this.patch({ phase: this.accepted ? "interrupted" : "connecting" });
  }

  protected showFailure(error: AppError): void {
    if (this.getSnapshot().phase === "completed") return;
    this.sender.detach();
    this.patch({ phase: "failed", error });
  }

  private finishQuietly(): void {
    if (this.ended) return;
    this.shutdown(true);
    this.patch({ connection: "closed" });
  }

  private cancelledByPeer(): void {
    if (this.ended || this.getSnapshot().phase === "completed") return;
    this.showCancelled();
    this.shutdown(true); // Hanging up tells the receiver its message arrived.
  }

  private showCancelled(): void {
    this.patch({ phase: "cancelled", connection: "closed", request: null, canRetry: false, error: null });
  }
}
