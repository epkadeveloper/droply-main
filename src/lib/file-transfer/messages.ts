/** Control messages exchanged as JSON strings on the data channel. */
import { z } from "zod";
import { totalChunks } from "./chunks";

export const MAX_FILES_PER_TRANSFER = 1000;

const fileIndex = z.number().int().min(0).max(MAX_FILES_PER_TRANSFER - 1);
const chunkCount = z.number().int().min(0).max(0xffffffff);

export const fileMetaSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(1024),
  size: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  type: z.string().max(255),
  lastModified: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  totalChunks: chunkCount,
});
export type FileMeta = z.infer<typeof fileMetaSchema>;

export const manifestSchema = z
  .strictObject({
    type: z.literal("manifest"),
    sessionId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
    chunkSize: z.number().int().min(1024).max(1024 * 1024),
    files: z.array(fileMetaSchema).min(1).max(MAX_FILES_PER_TRANSFER),
  })
  .refine((m) => m.files.every((f) => f.totalChunks === totalChunks(f.size, m.chunkSize)), {
    message: "Chunk counts do not match file sizes",
  })
  .refine((m) => new Set(m.files.map((f) => f.id)).size === m.files.length, { message: "Duplicate file id" })
  .refine((m) => Number.isSafeInteger(m.files.reduce((sum, f) => sum + f.size, 0)), { message: "Total too large" });
export type Manifest = z.infer<typeof manifestSchema>;

export const senderMessageSchema = z.union([
  manifestSchema,
  z.strictObject({ type: z.literal("file-end"), fileIndex }),
  z.strictObject({ type: z.literal("complete") }),
  z.strictObject({ type: z.literal("cancel") }),
  z.strictObject({ type: z.literal("fail") }),
]);
export type SenderMessage = z.infer<typeof senderMessageSchema>;

export const receiverMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("accept"),
    sessionId: z.string().max(64),
    /** For each file, the first chunk index the receiver still needs. */
    next: z.array(chunkCount).max(MAX_FILES_PER_TRANSFER),
  }),
  /** Chunks [0, chunks) of a file are stored. Drives flow control and progress. */
  z.strictObject({ type: z.literal("ack"), fileIndex, chunks: chunkCount }),
  z.strictObject({ type: z.literal("file-saved"), fileIndex }),
  /** Keeps the stall timer alive while a large file is being finalised. */
  z.strictObject({ type: z.literal("busy") }),
  z.strictObject({ type: z.literal("cancel") }),
  z.strictObject({ type: z.literal("fail") }),
]);
export type ReceiverMessage = z.infer<typeof receiverMessageSchema>;

export function parseMessage<T extends z.ZodType>(schema: T, raw: string): z.output<T> | null {
  try {
    const result = schema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
