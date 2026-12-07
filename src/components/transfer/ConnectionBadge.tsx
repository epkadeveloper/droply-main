import type { ConnectionStatus } from "@/lib/session/base";

const LABELS: Record<ConnectionStatus, [label: string, dot: string]> = {
  preparing: ["Preparing connection", "bg-muted"],
  finding: ["Finding device", "bg-warning animate-pulse"],
  connecting: ["Connecting", "bg-warning animate-pulse"],
  connected: ["Connected", "bg-success"],
  direct: ["Connected directly", "bg-success"],
  relay: ["Connected through relay", "bg-success"],
  failed: ["Connection failed", "bg-danger"],
  closed: ["Connection closed", "bg-muted"],
};

export function ConnectionBadge({
  status,
  peer,
  verification,
}: {
  status: ConnectionStatus;
  peer: string | null;
  verification: string | null;
}) {
  const [label, dot] = LABELS[status];
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-muted">
      <span className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5" data-testid="connection">
        <span aria-hidden className={`size-2 rounded-full ${dot}`} />
        {label}
      </span>
      {peer && <span>Other device: {peer}</span>}
      {verification && (
        <span title="Both devices should show the same number">
          Security code <strong className="font-mono text-ink" data-testid="verification">{verification}</strong>
        </span>
      )}
    </div>
  );
}
