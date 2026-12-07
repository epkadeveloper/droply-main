import { readRuntimeConfig } from "@/config/runtime";

export const dynamic = "force-dynamic";

/** Public, non-secret client configuration. TURN credentials are never served here. */
export function GET() {
  // Empty means "this site": server.ts serves signaling on the same port as the pages.
  // Set NEXT_PUBLIC_SIGNALING_URL only when signaling runs as a separate service.
  const signalingUrl = (process.env.NEXT_PUBLIC_SIGNALING_URL || "").trim();
  return Response.json(readRuntimeConfig(process.env, signalingUrl), { headers: { "Cache-Control": "no-store" } });
}
