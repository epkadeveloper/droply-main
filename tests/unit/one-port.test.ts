import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "@/config/csp";
import { loadConfig } from "../../services/signaling/src/config";
import { isAllowedOrigin, requestHosts } from "../../services/signaling/src/origin";

const request = (headers: Record<string, string>) => ({ headers }) as unknown as IncomingMessage;
const policy = { allowedOrigins: ["https://app.example"], sameOrigin: true, trustProxyHops: 0 };

describe("one-port configuration", () => {
  it("needs no ALLOWED_ORIGINS and defaults to port 3000", () => {
    const config = loadConfig({ NODE_ENV: "production" }, { sameOrigin: true });
    expect(config.allowedOrigins).toEqual([]);
    expect(config.sameOrigin).toBe(true);
    expect(config.port).toBe(3000);
    expect(loadConfig({ PORT: "8080" }, { sameOrigin: true }).port).toBe(8080);
    expect(loadConfig({}).sameOrigin).toBe(false);
  });
});

describe("origin check", () => {
  it("accepts the page's own host and listed origins only", () => {
    const lan = request({ host: "192.168.1.20:3000" });
    expect(isAllowedOrigin("http://192.168.1.20:3000", lan, policy)).toBe(true);
    expect(isAllowedOrigin("http://LOCALHOST:3000", request({ host: "localhost:3000" }), policy)).toBe(true);
    expect(isAllowedOrigin("https://app.example", lan, policy)).toBe(true);
    expect(isAllowedOrigin("https://evil.example", lan, policy)).toBe(false);
    expect(isAllowedOrigin("http://192.168.1.20:3001", lan, policy)).toBe(false);
    expect(isAllowedOrigin(undefined, lan, policy)).toBe(false);
    expect(isAllowedOrigin("null", lan, policy)).toBe(false);
    expect(isAllowedOrigin("http://192.168.1.20:3000", lan, { ...policy, sameOrigin: false })).toBe(false);
  });

  it("trusts X-Forwarded-Host only behind a configured proxy", () => {
    const proxied = request({ host: "127.0.0.1:3000", "x-forwarded-host": "droply.example" });
    expect(isAllowedOrigin("https://droply.example", proxied, policy)).toBe(false);
    expect(isAllowedOrigin("https://droply.example", proxied, { ...policy, trustProxyHops: 1 })).toBe(true);
  });

  it("ignores malformed Host headers", () => {
    expect(requestHosts(request({ host: "a b;c" }), 0)).toEqual([]);
    expect(requestHosts(request({ host: "[::1]:3000" }), 0)).toEqual(["[::1]:3000"]);
  });
});

describe("content security policy", () => {
  it("allows WebSockets to the address the page was opened on", () => {
    const csp = contentSecurityPolicy({ dev: false, hosts: ["192.168.1.20:3000"] });
    expect(csp).toContain("connect-src 'self' ws://192.168.1.20:3000 wss://192.168.1.20:3000;");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("adds an external signaling service and development allowances when asked", () => {
    const csp = contentSecurityPolicy({ dev: true, hosts: [], signalingUrl: "https://signal.example" });
    expect(csp).toContain("https://signal.example wss://signal.example ws:");
    expect(csp).toContain("'unsafe-eval'");
  });
});
