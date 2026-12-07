import { z } from "zod";

const list = (value: string | undefined): string[] =>
  (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const int = (fallback: number, min: number, max: number) =>
  z.preprocess(
    (v) => (v === undefined || v === "" ? fallback : Number(v)),
    z.number().int().min(min).max(max),
  );

const envSchema = z.object({
  NODE_ENV: z.string().optional(),
  PORT: z.string().optional(),
  SIGNALING_PORT: z.string().optional(),
  ALLOWED_ORIGINS: z.string().optional(),
  TRUST_PROXY_HOPS: int(0, 0, 5),
  ROOM_TTL_SECONDS: int(600, 30, 86_400),
  SESSION_TTL_SECONDS: int(43_200, 60, 172_800),
  RECONNECT_GRACE_SECONDS: int(120, 1, 3600),
  MAX_ROOMS: int(5000, 1, 1_000_000),
  MAX_CONNECTIONS_PER_IP: int(20, 1, 10_000),
  RATE_CREATE_PER_MINUTE: int(10, 1, 10_000),
  RATE_JOIN_PER_MINUTE: int(20, 1, 10_000),
  STUN_URL: z.string().optional(),
  TURN_URL: z.string().optional(),
  TURN_SECRET: z.string().optional(),
  TURN_TTL_SECONDS: int(43_200, 300, 172_800),
  TURN_USERNAME: z.string().optional(),
  TURN_CREDENTIAL: z.string().optional(),
});

export interface IceSettings {
  stunUrls: string[];
  turnUrls: string[];
  turnSecret?: string;
  turnTtlSeconds: number;
  turnUsername?: string;
  turnCredential?: string;
}

export interface SignalingConfig {
  port: number;
  allowedOrigins: string[];
  /** Pages from the same host may connect without being listed in ALLOWED_ORIGINS. */
  sameOrigin: boolean;
  trustProxyHops: number;
  roomTtlMs: number;
  sessionTtlMs: number;
  reconnectGraceMs: number;
  maxRooms: number;
  maxConnectionsPerIp: number;
  createPerMinute: number;
  joinPerMinute: number;
  ice: IceSettings;
}

export interface LoadOptions {
  /**
   * True when signaling runs inside the web app's own server (one port, see server.ts).
   * The page and the WebSocket then share an origin, so ALLOWED_ORIGINS is optional.
   */
  sameOrigin?: boolean;
}

export function loadConfig(source: Record<string, string | undefined>, options: LoadOptions = {}): SignalingConfig {
  const env = envSchema.parse(source);
  const production = env.NODE_ENV === "production";
  const sameOrigin = options.sameOrigin ?? false;
  let allowedOrigins = list(env.ALLOWED_ORIGINS).map((origin) => origin.replace(/\/+$/, ""));
  if (allowedOrigins.length === 0 && !sameOrigin) {
    if (production) throw new Error("ALLOWED_ORIGINS must be set when NODE_ENV=production");
    allowedOrigins = ["http://localhost:3000"];
  }
  if (allowedOrigins.includes("*")) throw new Error("ALLOWED_ORIGINS cannot contain a wildcard");

  const port = Number(env.PORT || (sameOrigin ? 3000 : env.SIGNALING_PORT || 3001));
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error("Invalid port");

  const turnUrls = list(env.TURN_URL);
  if (turnUrls.length > 0 && !env.TURN_SECRET && !(env.TURN_USERNAME && env.TURN_CREDENTIAL)) {
    throw new Error("TURN_URL requires TURN_SECRET, or TURN_USERNAME and TURN_CREDENTIAL");
  }

  return {
    port,
    allowedOrigins,
    sameOrigin,
    trustProxyHops: env.TRUST_PROXY_HOPS,
    roomTtlMs: env.ROOM_TTL_SECONDS * 1000,
    sessionTtlMs: env.SESSION_TTL_SECONDS * 1000,
    reconnectGraceMs: env.RECONNECT_GRACE_SECONDS * 1000,
    maxRooms: env.MAX_ROOMS,
    maxConnectionsPerIp: env.MAX_CONNECTIONS_PER_IP,
    createPerMinute: env.RATE_CREATE_PER_MINUTE,
    joinPerMinute: env.RATE_JOIN_PER_MINUTE,
    ice: {
      // An unset STUN_URL uses a public default; an empty string disables STUN.
      stunUrls: list(env.STUN_URL ?? "stun:stun.l.google.com:19302"),
      turnUrls,
      turnSecret: env.TURN_SECRET || undefined,
      turnTtlSeconds: env.TURN_TTL_SECONDS,
      turnUsername: env.TURN_USERNAME || undefined,
      turnCredential: env.TURN_CREDENTIAL || undefined,
    },
  };
}
