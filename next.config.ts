import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

const development = process.env.NODE_ENV === "development";
/** Set by Vercel during builds. server.ts does not run there. */
const onVercel = Boolean(process.env.VERCEL);
const signalingUrl = process.env.NEXT_PUBLIC_SIGNALING_URL?.trim();

if (onVercel && !signalingUrl) {
  throw new Error(
    "On Vercel, set NEXT_PUBLIC_SIGNALING_URL to your signaling service (for example https://droply-signal.onrender.com). " +
      "Vercel cannot host DROPly's in-memory signaling. See docs/DEPLOYMENT.md.",
  );
}

/** This computer's LAN addresses, so a phone on the same Wi-Fi can use the dev server. */
function lanAddresses(): string[] {
  return Object.values(networkInterfaces()).flatMap((list) =>
    (list ?? []).filter((net) => net.family === "IPv4" && !net.internal).map((net) => net.address),
  );
}

/**
 * Content-Security-Policy for Vercel, where the signaling service runs elsewhere.
 * Everywhere else server.ts sets it per request (src/config/csp.ts); keep the two in step.
 */
function vercelCsp(signaling: string): string {
  const url = new URL(signaling);
  const secure = url.protocol === "https:" || url.protocol === "wss:";
  const sources = [`${secure ? "https" : "http"}://${url.host}`, `${secure ? "wss" : "ws"}://${url.host}`];
  return [
    "default-src 'self'",
    // Next.js emits inline bootstrap scripts; a nonce would force every page to render dynamically.
    `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    `connect-src 'self' ${sources.join(" ")}${development ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: lanAddresses(),
  poweredByHeader: false,
  agentRules: false,
  turbopack: { root: import.meta.dirname },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          ...(onVercel && signalingUrl ? [{ key: "Content-Security-Policy", value: vercelCsp(signalingUrl) }] : []),
          // Room links must not leak to other sites.
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      { source: "/share/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
    ];
  },
};

export default nextConfig;
