import { z } from "zod";

export const KIB = 1024;
export const MIB = 1024 * 1024;

export const runtimeConfigSchema = z.object({
  /** Empty: signaling is served by this site itself (the default one-port setup). */
  signalingUrl: z.union([z.literal(""), z.url()]),
  chunkSizeBytes: z.number().int().min(16 * KIB).max(1024 * KIB),
  limits: z.object({
    maxFiles: z.number().int().min(1).max(1000),
    /** 0 means no application limit; the receiving device still has limits. */
    maxFileSizeBytes: z.number().int().min(0),
    maxTotalSizeBytes: z.number().int().min(0),
  }),
});

export type RuntimeConfig = z.infer<typeof runtimeConfigSchema>;
export type TransferLimits = RuntimeConfig["limits"];

function numberFrom(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = value === undefined || value === "" ? fallback : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

/** Server-side: turns environment variables into the public runtime configuration. */
export function readRuntimeConfig(env: Record<string, string | undefined>, signalingUrl: string): RuntimeConfig {
  return {
    signalingUrl,
    chunkSizeBytes: numberFrom(env.CHUNK_SIZE_KB, 256, 16, 1024) * KIB,
    limits: {
      maxFiles: numberFrom(env.MAX_FILES, 100, 1, 1000),
      maxFileSizeBytes: numberFrom(env.MAX_FILE_SIZE_MB, 0, 0, 1_000_000) * MIB,
      maxTotalSizeBytes: numberFrom(env.MAX_TOTAL_SIZE_MB, 0, 0, 1_000_000) * MIB,
    },
  };
}
