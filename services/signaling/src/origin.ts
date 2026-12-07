import type { IncomingMessage } from "node:http";

/** host, host:port, [ipv6] or [ipv6]:port. Anything else is ignored. */
const HOST_PATTERN = /^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i;

type HeaderSource = Pick<IncomingMessage, "headers">;

export interface OriginPolicy {
  /** Extra origins allowed to connect, e.g. a site on another domain. */
  allowedOrigins: string[];
  /** Accept pages served from the same host as the signaling endpoint. */
  sameOrigin: boolean;
  trustProxyHops: number;
}

/** Value set by the outermost trusted proxy; entries further left can be forged by the client. */
function fromTrustedProxy(value: string | string[] | undefined, trustProxyHops: number): string | undefined {
  if (trustProxyHops <= 0) return undefined;
  const chain = (Array.isArray(value) ? value.join(",") : (value ?? ""))
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return chain[Math.max(0, chain.length - trustProxyHops)];
}

/** Hosts the request was addressed to: the Host header, plus X-Forwarded-Host from a trusted proxy. */
export function requestHosts(req: HeaderSource, trustProxyHops: number): string[] {
  const hosts = [req.headers.host, fromTrustedProxy(req.headers["x-forwarded-host"], trustProxyHops)];
  return [...new Set(hosts.filter((host): host is string => Boolean(host && HOST_PATTERN.test(host))).map((host) => host.toLowerCase()))];
}

/**
 * Decides whether a WebSocket upgrade may proceed. Browsers always send Origin,
 * and CORS does not protect WebSockets, so this is the cross-site check.
 */
export function isAllowedOrigin(origin: string | undefined, req: HeaderSource, policy: OriginPolicy): boolean {
  if (!origin) return false;
  if (policy.allowedOrigins.includes(origin)) return true;
  if (!policy.sameOrigin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false; // includes the literal "null" origin
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  return requestHosts(req, policy.trustProxyHops).includes(url.host.toLowerCase());
}
