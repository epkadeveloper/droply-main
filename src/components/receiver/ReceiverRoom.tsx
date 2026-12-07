"use client";

import { Ban, CircleCheck, CircleX, Download, LoaderCircle, MonitorSmartphone, ShieldQuestion } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert } from "@/components/common/Alert";
import { StatusScreen } from "@/components/common/StatusScreen";
import { ConnectionBadge } from "@/components/transfer/ConnectionBadge";
import { FileList } from "@/components/transfer/FileList";
import { ProgressPanel } from "@/components/transfer/ProgressPanel";
import { button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import type { RuntimeConfig } from "@/config/runtime";
import { useClientValue } from "@/hooks/useClientValue";
import { useLeaveGuard } from "@/hooks/useLeaveGuard";
import { useSessionState } from "@/hooks/useSessionState";
import { canSaveToDisk } from "@/lib/file-transfer/sinks";
import { ReceiverSession, type ReceiverState } from "@/lib/session/receiver";
import { downloadBlob, isAppleMobile } from "@/lib/utils/browser";
import { appError } from "@/lib/utils/errors";
import { formatBytes } from "@/lib/utils/format";
import { parseShareSegment } from "@/lib/validation/join";

const OVER = new Set<ReceiverState["phase"]>(["completed", "rejected", "cancelled", "failed"]);
const LARGE_FOR_MOBILE = 500 * 1024 * 1024;

const goBack = (
  <>
    <Link href="/receive" className={button()}>
      Enter another code
    </Link>
    <Link href="/" className={button("secondary")}>
      Home
    </Link>
  </>
);

export function ReceiverRoom({ segment, config }: { segment: string; config: RuntimeConfig }) {
  const valid = parseShareSegment(segment) !== null;
  const [session, setSession] = useState<ReceiverSession | null>(null);
  const [saved, setSaved] = useState<ReadonlySet<number>>(new Set());
  const state = useSessionState(session);

  useEffect(() => {
    const ref = parseShareSegment(segment);
    if (!ref) return;
    let created: ReceiverSession | null = null;
    // Deferred so React's development double-mount doesn't send two join requests.
    const timer = setTimeout(() => {
      created = new ReceiverSession(ref, config);
      created.start();
      setSession(created);
    }, 0);
    return () => {
      clearTimeout(timer);
      created?.destroy();
    };
  }, [segment, config]);

  const unsaved = state?.received.some((item) => item.result.kind === "download" && !saved.has(item.index)) ?? false;
  useLeaveGuard(Boolean(state && (!OVER.has(state.phase) || (state.phase === "completed" && unsaved))));

  if (!valid) {
    return (
      <Card>
        <StatusScreen icon={CircleX} tone="danger" title={appError("invalid_code").title} actions={goBack}>
          {appError("invalid_code").message}
        </StatusScreen>
      </Card>
    );
  }

  const phase = state?.phase ?? "joining";

  return (
    <Card className="space-y-6">
      {phase === "joining" && <StatusScreen icon={LoaderCircle} busy title="Finding the share" />}
      {phase === "awaiting-approval" && (
        <StatusScreen icon={MonitorSmartphone} title="Waiting for the sender">
          <p>
            Ask the sender{state?.peerDevice ? ` (${state.peerDevice})` : ""} to accept this device. File details appear
            after approval.
          </p>
        </StatusScreen>
      )}
      {phase === "connecting" && (
        <StatusScreen icon={LoaderCircle} busy title="Connecting">
          Approved. Setting up the connection between your devices.
        </StatusScreen>
      )}
      {(phase === "review" || phase === "preparing") && state?.offer && session && (
        <Review session={session} state={state} busy={phase === "preparing"} />
      )}
      {(phase === "transferring" || phase === "interrupted") && state?.progress && (
        <div className="space-y-5">
          <div role="status">
          <h1 className="text-center text-2xl font-bold tracking-tight">
            {phase === "transferring" ? "Receiving files" : "Connection interrupted"}
          </h1>
          </div>
          {phase === "interrupted" && (
            <Alert tone="info">
              Trying to reconnect. Data already received is kept while this page stays open.
            </Alert>
          )}
          <ProgressPanel progress={state.progress} paused={phase === "interrupted"} />
        </div>
      )}
      {phase === "completed" && state && (
        <div className="space-y-5">
          <StatusScreen icon={CircleCheck} tone="success" title="Files received">
            {state.received.some((item) => item.result.kind === "download")
              ? "Save each file below. Temporary copies are deleted when you leave this page."
              : "Everything was saved to the location you chose."}
          </StatusScreen>
          <FileList
            files={state.received.map(({ file }) => ({ id: file.id, name: file.name, size: file.size }))}
            action={(index) => {
              const item = state.received[index]!;
              const { result } = item;
              if (result.kind === "disk") {
                return <span className="shrink-0 text-xs font-medium text-success">Saved</span>;
              }
              return (
                <button
                  type="button"
                  className={button(saved.has(item.index) ? "secondary" : "primary", "shrink-0 !px-3")}
                  aria-label={`Save ${result.savedAs}`}
                  onClick={() => {
                    downloadBlob(result.blob, result.savedAs);
                    setSaved((previous) => new Set(previous).add(item.index));
                  }}
                >
                  <Download aria-hidden className="size-4" /> {saved.has(item.index) ? "Save again" : "Save"}
                </button>
              );
            }}
          />
          <p className="text-center text-xs text-muted">Only open files from people you trust.</p>
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <Link href="/receive" className={button("secondary")}>
              Receive something else
            </Link>
            <Link href="/" className={button("ghost")}>
              Home
            </Link>
          </div>
        </div>
      )}
      {phase === "rejected" && (
        <StatusScreen icon={Ban} tone="danger" title="Request declined" actions={goBack}>
          The sender didn’t accept this device.
        </StatusScreen>
      )}
      {phase === "cancelled" && (
        <StatusScreen icon={Ban} tone="danger" title="Transfer cancelled" actions={goBack}>
          Nothing further will be received.
        </StatusScreen>
      )}
      {phase === "failed" && (
        <StatusScreen icon={CircleX} tone="danger" title={state?.error?.title ?? "Transfer failed"} actions={goBack}>
          {state?.error?.message}
        </StatusScreen>
      )}

      {state && session && !OVER.has(phase) && (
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
          {!state.signalingOnline && phase !== "joining" && <Alert tone="info">Reconnecting to the connection service…</Alert>}
          <ConnectionBadge status={state.connection} peer={state.peerDevice} verification={state.verification} />
          <button type="button" className={button("danger", "w-full")} onClick={() => session.cancel()}>
            {phase === "review" ? "Decline" : "Cancel"}
          </button>
        </>
      )}
    </Card>
  );
}

function Review({ session, state, busy }: { session: ReceiverSession; state: ReceiverState; busy: boolean }) {
  const offer = state.offer!;
  const disk = useClientValue(() => canSaveToDisk(offer.length), false);
  const apple = useClientValue(isAppleMobile, false);
  const total = offer.reduce((sum, file) => sum + file.size, 0);

  return (
    <div className="space-y-5">
      <StatusScreen icon={ShieldQuestion} title="Accept these files?">
        {state.peerDevice ?? "The sender"} wants to send you {formatBytes(total)}.
      </StatusScreen>
      <FileList files={offer} />
      {apple && total > LARGE_FOR_MOBILE && (
        <Alert tone="info" title="Large transfer on iPhone or iPad">
          Safari stores the data temporarily before you can save it and may stop if the screen locks or space runs
          short. Keep Safari in the foreground, or receive on a computer.
        </Alert>
      )}
      <div className="flex flex-col gap-3">
        {disk && (
          <button type="button" disabled={busy} className={button("primary", "w-full text-base")} onClick={() => session.accept("disk")}>
            {offer.length === 1 ? "Accept and choose where to save" : "Accept and choose a folder"}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          className={button(disk ? "secondary" : "primary", "w-full text-base")}
          onClick={() => session.accept("browser")}
        >
          {disk ? "Accept and save afterwards" : "Accept and receive"}
        </button>
      </div>
    </div>
  );
}
