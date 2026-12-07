export const FRAME_HEADER_BYTES = 8;
const FRAME_VERSION = 1;
/** Used when a browser doesn't report its SCTP message limit. */
const FALLBACK_MAX_MESSAGE = 64 * 1024;

export const totalChunks = (fileSize: number, chunkSize: number): number => Math.ceil(fileSize / chunkSize);

export function chunkRange(index: number, fileSize: number, chunkSize: number): { start: number; end: number } {
  const start = index * chunkSize;
  return { start, end: Math.min(fileSize, start + chunkSize) };
}

/** Bytes covered by the first `count` chunks of a file. */
export const bytesForChunks = (count: number, fileSize: number, chunkSize: number): number =>
  Math.min(fileSize, count * chunkSize);

/** Largest payload that fits the configured size and the connection's message limit. */
export function negotiateChunkSize(configured: number, maxMessageSize: number | null | undefined): number {
  const limit = maxMessageSize && maxMessageSize > FRAME_HEADER_BYTES ? maxMessageSize : FALLBACK_MAX_MESSAGE;
  return Math.min(configured, limit - FRAME_HEADER_BYTES);
}

/** Binary frame: version (u8), reserved (u8), file index (u16), chunk index (u32), payload. */
export function encodeFrame(fileIndex: number, chunkIndex: number, payload: Uint8Array): ArrayBuffer {
  const frame = new ArrayBuffer(FRAME_HEADER_BYTES + payload.byteLength);
  const view = new DataView(frame);
  view.setUint8(0, FRAME_VERSION);
  view.setUint16(2, fileIndex);
  view.setUint32(4, chunkIndex);
  new Uint8Array(frame, FRAME_HEADER_BYTES).set(payload);
  return frame;
}

export interface Frame {
  fileIndex: number;
  chunkIndex: number;
  payload: Uint8Array<ArrayBuffer>;
}

export function decodeFrame(frame: ArrayBuffer): Frame | null {
  if (frame.byteLength <= FRAME_HEADER_BYTES) return null;
  const view = new DataView(frame);
  if (view.getUint8(0) !== FRAME_VERSION) return null;
  return {
    fileIndex: view.getUint16(2),
    chunkIndex: view.getUint32(4),
    payload: new Uint8Array(frame, FRAME_HEADER_BYTES),
  };
}

/**
 * Tracks which chunks of one file have arrived. The data channel is ordered and
 * reliable, so received chunks always form the range [0, next); anything else
 * is rejected instead of silently producing a corrupt file.
 */
export class ChunkTracker {
  private nextIndex = 0;
  readonly total: number;

  constructor(
    readonly fileSize: number,
    readonly chunkSize: number,
  ) {
    this.total = totalChunks(fileSize, chunkSize);
  }

  get next(): number {
    return this.nextIndex;
  }

  get complete(): boolean {
    return this.nextIndex === this.total;
  }

  accept(index: number, length: number): boolean {
    if (index !== this.nextIndex || index >= this.total) return false;
    const { start, end } = chunkRange(index, this.fileSize, this.chunkSize);
    if (length !== end - start) return false;
    this.nextIndex += 1;
    return true;
  }
}
