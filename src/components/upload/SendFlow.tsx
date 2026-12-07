"use client";

import { Ban, CircleCheck, CircleX, LoaderCircle, MonitorSmartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert } from "@/components/common/Alert";
import { StatusScreen } from "@/components/common/StatusScreen";
import { ConnectionBadge } from "@/components/transfer/ConnectionBadge";
import { FileList } from "@/components/transfer/FileList";
import { ProgressPanel } from "@/components/transfer/ProgressPanel";
import { button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import type { RuntimeConfig } from "@/config/runtime";
import { useLeaveGuard } from "@/hooks/useLeaveGuard";
import { useSessionState } from "@/hooks/useSessionState";
import { SenderSession, type SenderState } from "@/lib/session/sender";
import { formatBytes } from "@/lib/utils/format";
import { checkLimits } from "@/lib/validation/files";
import { useSelection } from "@/stores/selection";
import { FileDropzone } from "./FileDropzone";
import { SharePanel } from "./SharePanel";

const OVER = new Set<SenderState["phase"]>(["completed", "cancelled", "failed"]);

export function SendFlow({ config }: { config: RuntimeConfig }) {
  const { files, add, remove, clear } = useSelection();
  const [session, setSession] = useState<SenderSession | null>(null);
  const state = useSessionState(session);

  useEffect(() => () => session?.destroy(), [session]);
  useLeaveGuard(Boolean(state && !OVER.has(state.phase)));

  const createShare = () => {
    const next = new SenderSession(files.map((item) => item.file), config, window.location.origin);
    next.start();
    setSession(next);
  };

  if (!session || !state) {
    const listed = files.map(({ id, file }) => ({ id, name: file.name, size: file.size }));
    const problem = files.length > 0 ? checkLimits(listed, config.limits) : null;
    return (
      <Card className="space-y-5">
        <div className="text-center">
          <h1 className="text-2xl font-bold tracking-tight">Send files</h1>
          <p className="text-muted">Files stay on this device until a receiver you approve connects.</p>
        </div>
        {files.length === 0 ? (
          <FileDropzone onFiles={add} />
        ) : (
          <>
            <FileList files={listed} onRemove={remove} />
            <FileDropzone onFiles={add} compact />
            {problem && <Alert>{problem}</Alert>}
            <button type="button" className={button("primary", "w-full text-base")} onClick={createShare} disabled={problem !== null}>
              Create share
            </button>
            <button type="button" className={button("ghost", "w-full")} onClick={clear}>
              Clear all
            </button>
          </>
        )}
      </Card>
    );
  }

  const { phase } = state;
  const total = files.reduce((sum, item) => sum + item.file.size, 0);
  const cancel = (
    <button type="button" className={button("danger", "w-full")} onClick={() => session.cancel()}>
      Cancel
    </button>
  );
  const again = (
    <>
      <button type="button" className={button()} onClick={() => setSession(null)}>
        Share again
      </button>
      <button
        type="button"
        className={button("secondary")}
        onClick={() => {
          clear();
          setSession(null);
        }}
      >
        Choose new files
      </button>
    </>
  );

  return (
    <Card className="space-y-6">
      {phase === "creating" && (
        <StatusScreen icon={LoaderCircle} busy title="Creating your share">
          Contacting the connection service. A sleeping server can take a few seconds.
        </StatusScreen>
      )}
      {phase === "waiting" && state.room && <SharePanel room={state.room} />}
      {phase === "request" && state.request && (
        <StatusScreen
          icon={MonitorSmartphone}
          title="Connection request"
          actions={
            <>
              <button type="button" className={button()} onClick={() => session.decide(true)}>
                Accept
              </button>
              <button type="button" className={button("secondary")} onClick={() => session.decide(false)}>
                Decline
              </button>
            </>
          }
        >
          <p>
            <strong className="text-ink">{state.request.device}</strong> wants to receive {files.length}{" "}
            {files.length === 1 ? "file" : "files"} ({formatBytes(total)}). Accept only if you expect this device.
          </p>
        </StatusScreen>
      )}
      {(phase === "connecting" || phase === "awaiting-accept") && (
        <StatusScreen
          icon={LoaderCircle}
          busy
          title={phase === "connecting" ? "Connecting" : "Waiting for the receiver to accept"}
        >
          Keep this page open.
        </StatusScreen>
      )}
      {(phase === "transferring" || phase === "interrupted") && state.progress && (
        <div className="space-y-5">
          <div role="status">
          <h1 className="text-center text-2xl font-bold tracking-tight">
            {phase === "transferring" ? "Sending files" : "Connection interrupted"}
          </h1>
          </div>
          {phase === "interrupted" && (
            <Alert tone="info">Trying to reconnect. Keep both pages open and the transfer resumes where it stopped.</Alert>
          )}
          <ProgressPanel progress={state.progress} paused={phase === "interrupted"} />
        </div>
      )}
      {phase === "completed" && (
        <StatusScreen icon={CircleCheck} tone="success" title="Transfer complete" actions={again}>
          The receiver confirmed {files.length === 1 ? "the file" : `all ${files.length} files`} ({formatBytes(total)}).
        </StatusScreen>
      )}
      {phase === "cancelled" && (
        <StatusScreen icon={Ban} tone="danger" title="Transfer cancelled" actions={again}>
          The share is closed.
        </StatusScreen>
      )}
      {phase === "failed" && (
        <StatusScreen icon={CircleX} tone="danger" title={state.error?.title ?? "Transfer failed"} actions={again}>
          {state.error?.message}
        </StatusScreen>
      )}

      {!OVER.has(phase) && (
        <>
          {state.error && (
            <Alert title={state.error.title}>
              {state.error.message}
              {state.canRetry && (
                <button type="button" className={button("primary", "mt-3 flex")} onClick={() => session.retry()}>
                  Retry connection
                </button>
              )}
            </Alert>
          )}
          {!state.signalingOnline && phase !== "creating" && (
            <Alert tone="info">Reconnecting to the connection service…</Alert>
          )}
          <ConnectionBadge status={state.connection} peer={state.peerDevice} verification={state.verification} />
          {cancel}
        </>
      )}
    </Card>
  );
}
