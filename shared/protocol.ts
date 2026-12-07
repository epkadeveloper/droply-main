/**
 * Signaling protocol shared by the web app and the signaling service.
 * Only coordination data is described here. File names and file bytes never
 * appear in this protocol: they travel over the WebRTC data channel.
 */
import { z } from "zod";

/** 32 unambiguous characters (no 0/O or 1/I). */
export const ROOM_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const ROOM_CODE_LENGTH = 8;
export const MAX_SIGNAL_MESSAGE_BYTES = 64 * 1024;

const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const ROOM_CODE_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

export function isRoomId(value: string): boolean {
  return ROOM_ID_PATTERN.test(value);
}

/** Accepts "abcd-efgh", "ABCD EFGH" and so on. Returns null when invalid. */
export function normalizeRoomCode(input: string): string | null {
  const compact = input.replace(/[\s-]/g, "").toUpperCase();
  return ROOM_CODE_PATTERN.test(compact) ? compact : null;
}

export function formatRoomCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

const roomIdSchema = z.string().regex(ROOM_ID_PATTERN);
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
/** Short browser/OS label such as "Firefox on Linux". Printable characters only. */
const deviceSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[\p{L}\p{N} .,()_/-]+$/u);

export const roleSchema = z.enum(["host", "guest"]);
export type Role = z.infer<typeof roleSchema>;

export const createRoomSchema = z.strictObject({ device: deviceSchema });

export const joinRoomSchema = z
  .strictObject({
    roomId: roomIdSchema.optional(),
    code: z.string().regex(ROOM_CODE_PATTERN).optional(),
    device: deviceSchema,
  })
  .refine((v) => (v.roomId === undefined) !== (v.code === undefined), {
    message: "Provide exactly one of roomId or code",
  });

export const decisionSchema = z.strictObject({
  requestId: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
  accept: z.boolean(),
});

export const resumeSchema = z.strictObject({
  roomId: roomIdSchema,
  role: roleSchema,
  token: tokenSchema,
});

const generationSchema = z.number().int().min(1).max(1_000_000);

export const iceCandidateSchema = z.strictObject({
  candidate: z.string().max(2048),
  sdpMid: z.string().max(64).nullable().optional(),
  sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
  usernameFragment: z.string().max(256).nullable().optional(),
});

export const signalSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("offer"), generation: generationSchema, sdp: z.string().min(1).max(48_000) }),
  z.strictObject({ kind: z.literal("answer"), generation: generationSchema, sdp: z.string().min(1).max(48_000) }),
  z.strictObject({ kind: z.literal("ice"), generation: generationSchema, candidate: iceCandidateSchema }),
  /** The guest asks the host to negotiate a fresh connection. */
  z.strictObject({ kind: z.literal("restart") }),
]);
export type Signal = z.infer<typeof signalSchema>;

export type ErrorCode =
  | "invalid_request"
  | "rate_limited"
  | "room_not_found"
  | "room_expired"
  | "room_busy"
  | "unauthorized"
  | "server_busy"
  | "peer_unavailable";

export type Ack<T> = { ok: true; data: T } | { ok: false; error: ErrorCode };
type AckFn<T> = (response: Ack<T>) => void;

export interface IceServerConfig {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface RoomCreated {
  roomId: string;
  code: string;
  token: string;
  expiresAt: number;
}
export interface JoinPending {
  roomId: string;
  requestId: string;
  expiresAt: number;
  hostDevice: string;
}
export interface Resumed {
  expiresAt: number;
}

export type RoomClosedReason = "expired" | "host_left" | "peer_left";

export interface ClientToServerEvents {
  "room:create": (payload: z.input<typeof createRoomSchema>, ack: AckFn<RoomCreated>) => void;
  "room:join": (payload: z.input<typeof joinRoomSchema>, ack: AckFn<JoinPending>) => void;
  "room:decision": (payload: z.input<typeof decisionSchema>, ack: AckFn<null>) => void;
  "room:resume": (payload: z.input<typeof resumeSchema>, ack: AckFn<Resumed>) => void;
  "room:leave": (ack: AckFn<null>) => void;
  signal: (payload: Signal, ack: AckFn<null>) => void;
}

export interface ServerToClientEvents {
  "join:request": (payload: { requestId: string; device: string }) => void;
  "join:cancelled": (payload: { requestId: string }) => void;
  "join:approved": (payload: { token: string; expiresAt: number }) => void;
  "join:rejected": () => void;
  /** Both peers are present and authorised; a WebRTC negotiation may start. */
  "peer:ready": (payload: { iceServers: IceServerConfig[]; peerDevice: string }) => void;
  "peer:disconnected": () => void;
  signal: (payload: Signal) => void;
  "room:closed": (payload: { reason: RoomClosedReason }) => void;
}
