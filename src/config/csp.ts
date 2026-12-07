/**
 * Content-Security-Policy for the one-port setup, built for each request by server.ts
 * so the WebSocket address always matches the address the page was opened on
 * (localhost, a LAN IP or a domain) without rebuilding.
 * When signaling runs on another host, next.config.mjs sends the policy instead.
 */
export interface CspInput {
  dev: boolean;
  /** Hosts this request was addressed to, already validated (see requestHosts). */
  hosts: string[];
}

export function contentSecurityPolicy({ dev, hosts }: CspInput): string {
  const connect = [
    "'self'",
    // 'self' covers ws:/wss: in current browsers; listed explicitly for older ones.
    ...hosts.flatMap((host) => [`ws://${host}`, `wss://${host}`]),
    ...(dev ? ["ws:"] : []),
  ];
  return [
    "default-src 'self'",
    // Next.js emits inline bootstrap scripts; a nonce would force every page to render dynamically.
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    `connect-src ${[...new Set(connect)].join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
