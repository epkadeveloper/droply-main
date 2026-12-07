/**
 * Content-Security-Policy, built for each request by server.ts so the WebSocket
 * address always matches the address the page was opened on (localhost, a LAN IP
 * or a domain) without rebuilding.
 */
export interface CspInput {
  dev: boolean;
  /** Hosts this request was addressed to, already validated (see requestHosts). */
  hosts: string[];
  /** Only for split deployments: an external signaling service URL. */
  signalingUrl?: string;
}

function externalSignaling(value: string | undefined): string[] {
  if (!value) return [];
  try {
    const url = new URL(value);
    const secure = url.protocol === "https:" || url.protocol === "wss:";
    return [`${secure ? "https" : "http"}://${url.host}`, `${secure ? "wss" : "ws"}://${url.host}`];
  } catch {
    return [];
  }
}

export function contentSecurityPolicy({ dev, hosts, signalingUrl }: CspInput): string {
  const connect = [
    "'self'",
    // 'self' covers ws:/wss: in current browsers; listed explicitly for older ones.
    ...hosts.flatMap((host) => [`ws://${host}`, `wss://${host}`]),
    ...externalSignaling(signalingUrl),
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
