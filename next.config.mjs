// Plain JavaScript on purpose: hosts whose build servers can't load Next.js's native
// compiler (Hostinger web/cloud hosting, older Linux) cannot compile a next.config.ts.
import { networkInterfaces } from "node:os";

const development = process.env.NODE_ENV === "development";
/** Set by Vercel during builds. */
const onVercel = Boolean(process.env.VERCEL);
/** Set only when signaling runs on a separate host (Vercel, Hostinger web/cloud hosting). */
const signalingUrl = process.env.NEXT_PUBLIC_SIGNALING_URL?.trim();

if (onVercel && !signalingUrl) {
  throw new Error(
    "On Vercel, set NEXT_PUBLIC_SIGNALING_URL to your signaling service (for example https://droply-signal.onrender.com). " +
      "Vercel cannot host DROPly's in-memory signaling. See docs/DEPLOYMENT.md.",
  );
}

/** This computer's LAN addresses, so a phone on the same Wi-Fi can use the dev server. */
function lanAddresses() {
  return Object.values(networkInterfaces()).flatMap((list) =>
    (list ?? []).filter((net) => net.family === "IPv4" && !net.internal).map((net) => net.address),
  );
}

/**
 * Content-Security-Policy when signaling runs on another host. In the one-port setup
 * server.ts sets it per request instead (src/config/csp.ts); keep the two in step.
 * @param {string} signaling
 */
function externalSignalingCsp(signaling) {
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

/** @type {import("next").NextConfig} */
const nextConfig = {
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
          ...(signalingUrl ? [{ key: "Content-Security-Policy", value: externalSignalingCsp(signalingUrl) }] : []),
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
