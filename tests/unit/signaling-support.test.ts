import { createHmac } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../services/signaling/src/config";
import { buildIceServers } from "../../services/signaling/src/ice";
import { RateLimiter } from "../../services/signaling/src/rateLimiter";
import { clientIp } from "../../services/signaling/src/server";
import { signalSchema, joinRoomSchema } from "../../shared/protocol";

describe("rate limiter", () => {
  it("blocks past the limit, recovers after the window and reclaims memory", () => {
    let time = 0;
    const limiter = new RateLimiter(2, 1000, () => time);
    expect([limiter.take("a"), limiter.take("a"), limiter.take("a"), limiter.take("b")]).toEqual([true, true, false, true]);
    time = 1000;
    limiter.sweep();
    expect(limiter.size).toBe(0);
    expect(limiter.take("a")).toBe(true);
  });
});

describe("configuration", () => {
  it("requires explicit origins in production and rejects wildcards", () => {
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(/ALLOWED_ORIGINS/);
    expect(() => loadConfig({ ALLOWED_ORIGINS: "*" })).toThrow(/wildcard/);
    expect(loadConfig({ ALLOWED_ORIGINS: "https://a.example/, https://b.example" }).allowedOrigins).toEqual([
      "https://a.example",
      "https://b.example",
    ]);
  });
  it("requires credentials for TURN and allows STUN to be disabled", () => {
    expect(() => loadConfig({ TURN_URL: "turn:t.example:3478" })).toThrow(/TURN/);
    expect(loadConfig({ STUN_URL: "" }).ice.stunUrls).toEqual([]);
    expect(loadConfig({}).ice.stunUrls).toHaveLength(1);
  });
});

describe("ICE servers", () => {
  it("issues expiring HMAC credentials without exposing the secret", () => {
    const { ice } = loadConfig({ TURN_URL: "turn:t.example:3478", TURN_SECRET: "top-secret", TURN_TTL_SECONDS: "600" });
    const servers = buildIceServers(ice, 1_000_000_000);
    const turn = servers[1]!;
    expect(turn.username).toMatch(/^1000600:[0-9a-f]{16}$/);
    expect(turn.credential).toBe(createHmac("sha1", "top-secret").update(turn.username!).digest("base64"));
    expect(JSON.stringify(servers)).not.toContain("top-secret");
  });
});

describe("client address", () => {
  const request = { headers: { "x-forwarded-for": "6.6.6.6, 1.2.3.4" }, socket: { remoteAddress: "10.0.0.1" } } as unknown as IncomingMessage;
  it("ignores forwarded headers unless a proxy is trusted", () => {
    expect(clientIp(request, 0)).toBe("10.0.0.1");
    expect(clientIp(request, 1)).toBe("1.2.3.4"); // not the forgeable left-most value
  });
});

describe("payload validation", () => {
  it("rejects malformed signaling payloads", () => {
    expect(signalSchema.safeParse({ kind: "offer", generation: 1, sdp: "x".repeat(60_000) }).success).toBe(false);
    expect(signalSchema.safeParse({ kind: "offer", generation: 1, sdp: "v=0", extra: 1 }).success).toBe(false);
    expect(signalSchema.safeParse({ kind: "nope" }).success).toBe(false);
    expect(joinRoomSchema.safeParse({ device: "d" }).success).toBe(false);
    expect(joinRoomSchema.safeParse({ device: "<script>", code: "ABCD2345" }).success).toBe(false);
    expect(joinRoomSchema.safeParse({ device: "Chrome on Linux", code: "ABCD2345" }).success).toBe(true);
  });
});
