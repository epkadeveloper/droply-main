import type { RuntimeConfig } from "@/config/runtime";
import type { FileMeta } from "@/lib/file-transfer/messages";
import { FileReceiver, type ReceivedFile, type ReceiverFailure } from "@/lib/file-transfer/receiver";
import { StorageError, createSaveTarget, type SaveMode } from "@/lib/file-transfer/sinks";
import { request } from "@/lib/signaling/client";
import { deviceLabel, randomId } from "@/lib/utils/browser";
import { appError, type AppError } from "@/lib/utils/errors";
import { checkLimits } from "@/lib/validation/files";
import type { RoomRef } from "@/lib/validation/join";
import type { OpenConnection } from "@/lib/webrtc/peer";
import type { JoinPending } from "../../../shared/protocol";
import { Session, initialSessionState, type SessionState } from "./base";

export type ReceiverPhase =
  | "joining"
  | "awaiting-approval"
  | "connecting"
  | "review"
  | "preparing"
  | "transferring"
  | "interrupted"
  | "completed"
  | "rejected"
  | "cancelled"
  | "failed";

export interface ReceiverState extends SessionState {
  phase: ReceiverPhase;
  offer: FileMeta[] | null;
  received: ReceivedFile[];
}

export const initialReceiverState: ReceiverState = {
  ...initialSessionState,
  phase: "joining",
  offer: null,
  received: [],
};

const FAILURES: Record<ReceiverFailure, Parameters<typeof appError>[0]> = {
  protocol_error: "protocol_error",
  storage_full: "storage_full",
  permission_denied: "permission_denied",
  storage_unavailable: "storage_unavailable",
  sender_failed: "peer_failed",
};

export class ReceiverSession extends Session<ReceiverState> {
  private readonly receiver: FileReceiver;

  constructor(
    private readonly ref: RoomRef,
    config: RuntimeConfig,
  ) {
    super("guest", config, initialReceiverState);
    this.receiver = new FileReceiver({
      onOffer: (files) => {
        const problem = checkLimits(files, config.limits);
        if (problem) {
          void this.receiver.cancel();
          return this.end(appError("file_too_large"));
        }
        const phase = this.getSnapshot().phase === "preparing" ? "preparing" : "review";
        this.patch({ offer: files, phase, error: null });
      },
      onProgress: (progress) => {
        this.patch({ progress });
      },
      onFile: (file) => this.patch({ received: [...this.getSnapshot().received, file] }),
      onCompleted: () => {
        this.setAwake(false);
        this.patch({ phase: "completed", error: null, canRetry: false });
        // If the sender's confirmation never arrives, still release the connection.
        setTimeout(() => this.finishQuietly(), 10_000);
      },
      onSenderConfirmed: () => this.finishQuietly(),
      onCancelled: () => this.finishAs("cancelled"),
      onFailed: (reason) => this.end(appError(FAILURES[reason])),
      onStalled: () => this.link.reset(),
    });
  }

  override start(): void {
    this.socket.on("join:approved", ({ token }) => {
      this.token = token;
      this.patch({ phase: "connecting", connection: "finding" });
    });
    this.socket.on("join:rejected", () => this.finishAs("rejected"));
    this.socket.on("peer:disconnected", () => {
      if (!this.link.isOpen) this.patch({ connection: "finding" });
    });
    super.start();
  }

  /**
   * Chooses the destination and starts receiving. Call directly from a click:
   * the system file picker requires a user gesture.
   */
  async accept(mode: SaveMode): Promise<void> {
    const { offer, phase } = this.getSnapshot();
    if (!offer || phase !== "review" || this.ended) return;
    const target = createSaveTarget(mode, offer, randomId());
    this.patch({ phase: "preparing", error: null });
    try {
      const ready = await target;
      if (this.ended) return void ready.dispose();
      this.patch({ phase: this.link.isOpen ? "transferring" : "interrupted" });
      this.setAwake(true);
      this.receiver.accept(ready);
    } catch (error) {
      if (this.ended) return;
      const dismissed = error instanceof DOMException && error.name === "AbortError";
      const code = error instanceof StorageError ? error.code : "permission_denied";
      this.patch({ phase: "review", error: dismissed ? null : appError(code) });
    }
  }

  cancel(): void {
    if (this.ended || this.getSnapshot().phase === "completed") return;
    void this.receiver.cancel();
    this.showOutcome("cancelled");
    void this.receiver.dispose();
    this.shutdownAfterPeer();
  }

  /** Also deletes temporary browser storage, so downloads are no longer available. */
  override destroy(): void {
    void this.receiver.dispose();
    super.destroy();
  }

  protected async enter(): Promise<void> {
    const pending = await request<JoinPending>((ack) =>
      this.socket.emit("room:join", { ...this.ref, device: deviceLabel() }, ack),
    );
    if (this.ended) return;
    this.roomId = pending.roomId;
    // The approval can arrive before this continuation runs.
    this.patch({
      peerDevice: pending.hostDevice,
      ...(this.getSnapshot().phase === "joining" ? { phase: "awaiting-approval" as const } : {}),
    });
  }

  protected onChannel(connection: OpenConnection): void {
    if (this.receiver.isAccepted && !this.receiver.isCompleted) this.patch({ phase: "transferring" });
    this.receiver.attach(connection.channel);
  }

  protected onChannelLost(): void {
    this.receiver.detach();
  }

  protected isTransferActive(): boolean {
    return !this.receiver.isCompleted;
  }

  protected showInterrupted(): void {
    const phase = this.getSnapshot().phase;
    if (phase === "transferring") this.patch({ phase: "interrupted" });
    else if (phase === "review") this.patch({ phase: "connecting", offer: null });
  }

  protected showFailure(error: AppError): void {
    if (this.getSnapshot().phase === "completed") return;
    void this.receiver.dispose();
    this.patch({ phase: "failed", error, received: [] });
  }

  private finishQuietly(): void {
    if (this.ended) return;
    this.receiver.detach();
    this.shutdown(true);
    this.patch({ connection: "closed" });
  }

  private finishAs(phase: "cancelled" | "rejected"): void {
    if (this.ended || this.getSnapshot().phase === "completed") return;
    this.showOutcome(phase);
    void this.receiver.dispose();
    // Hanging up tells the sender its message arrived. A rejected request has no room to leave.
    this.shutdown(phase !== "rejected");
  }

  private showOutcome(phase: "cancelled" | "rejected"): void {
    this.patch({ phase, connection: "closed", received: [], canRetry: false, error: null });
  }
}
