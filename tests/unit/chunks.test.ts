import { describe, expect, it } from "vitest";
import {
  ChunkTracker,
  FRAME_HEADER_BYTES,
  bytesForChunks,
  chunkRange,
  decodeFrame,
  encodeFrame,
  negotiateChunkSize,
  totalChunks,
} from "@/lib/file-transfer/chunks";

const KB = 1024;

describe("chunk calculation", () => {
  it("covers every byte exactly once", () => {
    for (const size of [0, 1, 255 * KB, 256 * KB, 256 * KB + 1, 3 * 1024 ** 3]) {
      const count = totalChunks(size, 256 * KB);
      expect(bytesForChunks(count, size, 256 * KB)).toBe(size);
      if (count > 0) {
        expect(chunkRange(0, size, 256 * KB).start).toBe(0);
        expect(chunkRange(count - 1, size, 256 * KB).end).toBe(size);
      }
    }
    expect(totalChunks(3 * 1024 ** 3, 256 * KB)).toBe(12288);
  });
  it("fits chunks inside the connection's message limit", () => {
    expect(negotiateChunkSize(256 * KB, 256 * KB)).toBe(256 * KB - FRAME_HEADER_BYTES);
    expect(negotiateChunkSize(256 * KB, 1024 * KB)).toBe(256 * KB);
    expect(negotiateChunkSize(256 * KB, null)).toBe(64 * KB - FRAME_HEADER_BYTES);
  });
});

describe("frames", () => {
  it("round-trips headers and payload", () => {
    const frame = encodeFrame(7, 70_000, new Uint8Array([1, 2, 3]));
    expect(decodeFrame(frame)).toMatchObject({ fileIndex: 7, chunkIndex: 70_000, payload: new Uint8Array([1, 2, 3]) });
  });
  it("rejects short or unknown frames", () => {
    expect(decodeFrame(new ArrayBuffer(4))).toBeNull();
    expect(decodeFrame(new Uint8Array(20).buffer)).toBeNull();
  });
});

describe("chunk ordering", () => {
  it("accepts only the next chunk with the exact length", () => {
    const tracker = new ChunkTracker(2500, 1000);
    expect(tracker.accept(1, 1000)).toBe(false); // gap
    expect(tracker.accept(0, 999)).toBe(false); // truncated
    expect(tracker.accept(0, 1000)).toBe(true);
    expect(tracker.accept(0, 1000)).toBe(false); // duplicate
    expect(tracker.accept(1, 1000)).toBe(true);
    expect(tracker.next).toBe(2);
    expect(tracker.accept(2, 500)).toBe(true);
    expect(tracker.complete).toBe(true);
    expect(tracker.accept(3, 1)).toBe(false);
  });
  it("treats an empty file as complete", () => {
    expect(new ChunkTracker(0, 1000).complete).toBe(true);
  });
});
