import { Check } from "lucide-react";
import type { TransferProgress } from "@/lib/file-transfer/progress";
import { fileExtension, formatBytes, formatDuration } from "@/lib/utils/format";

function Bar({ percent, label, thin = false }: { percent: number; label: string; thin?: boolean }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={`overflow-hidden rounded-full bg-subtle ${thin ? "h-1.5" : "h-3"}`}
    >
      <div className="progress-fill h-full rounded-full" style={{ width: `${percent}%` }} />
    </div>
  );
}

export function ProgressPanel({ progress, paused }: { progress: TransferProgress; paused: boolean }) {
  const { percent, speed, etaSeconds, transferredBytes, totalBytes, files } = progress;
  return (
    <div className="space-y-5">
      <div>
        <div className="mb-2 flex items-end justify-between gap-3">
          <span className="text-4xl font-bold tabular-nums" data-testid="percent">
            {percent}%
          </span>
          <span className="text-right text-sm text-muted tabular-nums">
            {formatBytes(transferredBytes)} of {formatBytes(totalBytes)}
          </span>
        </div>
        <Bar percent={percent} label="Overall transfer progress" />
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-subtle p-3">
            <dt className="text-xs text-muted">Speed</dt>
            <dd className="font-semibold tabular-nums">{paused ? "Paused" : speed === null ? "Measuring…" : `${formatBytes(speed)}/s`}</dd>
          </div>
          <div className="rounded-xl bg-subtle p-3">
            <dt className="text-xs text-muted">Time remaining</dt>
            <dd className="font-semibold tabular-nums">{paused || etaSeconds === null ? "—" : formatDuration(etaSeconds)}</dd>
          </div>
        </dl>
      </div>
      <ul className="max-h-72 space-y-3 overflow-y-auto">
        {files.map((file) => {
          const done = file.status === "done";
          // An empty file has no bytes to count; it is complete only once saved.
          const share = done ? 100 : file.size === 0 ? 0 : Math.floor((file.transferred / file.size) * 100);
          return (
            <li key={file.id} className="text-sm">
              <div className="mb-1 flex items-center justify-between gap-3">
                <span className="min-w-0 truncate font-medium" title={file.name}>
                  {file.name}
                </span>
                <span className="flex shrink-0 items-center gap-1 text-xs text-muted">
                  {fileExtension(file.name)} · {formatBytes(file.size)} ·{" "}
                  {done ? (
                    <>
                      <Check aria-hidden className="size-3.5 text-success" /> Done
                    </>
                  ) : file.status === "queued" ? (
                    "Queued"
                  ) : (
                    `${share}%`
                  )}
                </span>
              </div>
              <Bar percent={share} label={`Progress for ${file.name}`} thin />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
