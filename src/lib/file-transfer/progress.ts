export interface FileProgress {
  id: string;
  name: string;
  size: number;
  type: string;
  transferred: number;
  status: "queued" | "active" | "done";
}

export interface TransferProgress {
  files: FileProgress[];
  totalBytes: number;
  transferredBytes: number;
  percent: number;
  /** Bytes per second over the recent window; null until measurable. */
  speed: number | null;
  etaSeconds: number | null;
}

/** Floors so that 100% is only shown once every byte is confirmed. */
export function percentOf(done: number, total: number, complete: boolean): number {
  if (total === 0) return complete ? 100 : 0;
  return Math.min(100, Math.floor((done / total) * 100));
}

/** Sliding-window throughput meter fed with confirmed byte counts. */
export class SpeedMeter {
  private samples: { time: number; bytes: number }[] = [];

  constructor(
    private readonly windowMs = 4000,
    private readonly now: () => number = () => performance.now(),
  ) {}

  reset(): void {
    this.samples = [];
  }

  record(bytes: number): void {
    const time = this.now();
    this.samples.push({ time, bytes });
    while (this.samples.length > 2 && time - this.samples[0]!.time > this.windowMs) this.samples.shift();
  }

  speed(): number | null {
    const first = this.samples[0];
    const last = this.samples.at(-1);
    if (!first || !last) return null;
    // Measuring to "now" makes the figure decay when data stops arriving.
    const elapsed = this.now() - first.time;
    if (elapsed < 500) return null;
    return ((last.bytes - first.bytes) * 1000) / elapsed;
  }
}

export function buildProgress(
  files: readonly Omit<FileProgress, "status">[],
  done: readonly boolean[],
  meter: SpeedMeter,
): TransferProgress {
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  const transferredBytes = files.reduce((sum, file) => sum + file.transferred, 0);
  const activeIndex = done.findIndex((value) => !value);
  const speed = activeIndex === -1 ? null : meter.speed();
  return {
    files: files.map((file, index) => ({
      ...file,
      status: done[index] ? "done" : index === activeIndex ? "active" : "queued",
    })),
    totalBytes,
    transferredBytes,
    percent: percentOf(transferredBytes, totalBytes, activeIndex === -1),
    speed,
    etaSeconds: speed && speed > 0 ? (totalBytes - transferredBytes) / speed : null,
  };
}
