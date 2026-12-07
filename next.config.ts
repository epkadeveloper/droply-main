import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

// The Content-Security-Policy is set per request by server.ts (see src/config/csp.ts),
// so it always allows the WebSocket address the page was opened on.

/** This computer's LAN addresses, so a phone on the same Wi-Fi can use the dev server. */
function lanAddresses(): string[] {
  return Object.values(networkInterfaces()).flatMap((list) =>
    (list ?? []).filter((net) => net.family === "IPv4" && !net.internal).map((net) => net.address),
  );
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
