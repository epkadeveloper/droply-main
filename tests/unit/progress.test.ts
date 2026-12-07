import { describe, expect, it } from "vitest";
import { SpeedMeter, buildProgress, percentOf } from "@/lib/file-transfer/progress";
import { formatBytes, formatDuration } from "@/lib/utils/format";

describe("progress", () => {
  it("never rounds up to 100%", () => {
    expect(percentOf(999, 1000, false)).toBe(99);
    expect(percentOf(1000, 1000, true)).toBe(100);
    expect(percentOf(0, 0, false)).toBe(0);
    expect(percentOf(0, 0, true)).toBe(100);
  });
  it("measures speed over a window and decays when idle", () => {
    let time = 0;
    const meter = new SpeedMeter(4000, () => time);
    meter.record(0);
    expect(meter.speed()).toBeNull();
    time = 1000;
    meter.record(5000);
    expect(meter.speed()).toBe(5000);
    time = 5000;
    expect(meter.speed()).toBe(1000);
  });
  it("derives totals, file states and remaining time", () => {
    let time = 0;
    const meter = new SpeedMeter(4000, () => time);
    meter.record(0);
    time = 1000;
    meter.record(150);
    const files = [
      { id: "a", name: "a", size: 100, type: "", transferred: 100 },
      { id: "b", name: "b", size: 100, type: "", transferred: 50 },
      { id: "c", name: "c", size: 100, type: "", transferred: 0 },
    ];
    const progress = buildProgress(files, [true, false, false], meter);
    expect(progress).toMatchObject({ totalBytes: 300, transferredBytes: 150, percent: 50, speed: 150, etaSeconds: 1 });
    expect(progress.files.map((f) => f.status)).toEqual(["done", "active", "queued"]);
    expect(buildProgress(files, [true, true, true], meter).etaSeconds).toBeNull();
  });
  it("formats sizes and durations", () => {
    expect([formatBytes(0), formatBytes(1536), formatBytes(3 * 1024 ** 3)]).toEqual(["0 B", "1.50 KB", "3.00 GB"]);
    expect([formatDuration(5), formatDuration(125), formatDuration(7300)]).toEqual(["5s", "2m 5s", "2h 1m"]);
  });
});
