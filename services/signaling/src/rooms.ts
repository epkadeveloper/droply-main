import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type ErrorCode,
  type Role,
  type RoomClosedReason,
} from "../../../shared/protocol";

/** A sender may decline this many requests before the room stops accepting more. */
export const MAX_REJECTIONS = 5;

export const generateRoomId = (): string => randomBytes(16).toString("base64url");
export const generateToken = (): string => randomBytes(32).toString("base64url");
const generateRequestId = (): string => randomBytes(12).toString("base64url");

export function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

const hash = (token: string): Buffer => createHash("sha256").update(token).digest();

export interface Member {
  /** null while the member is temporarily disconnected. */
  socketId: string | null;
  device: string;
  disconnectedAt: number | null;
  /** Only the hash is kept. Guests have none until the host approves them. */
  tokenHash: Buffer | null;
}

export interface Guest extends Member {
  requestId: string;
  approved: boolean;
}

export interface Room {
  id: string;
  code: string;
  expiresAt: number;
  host: Member;
  guest: Guest | null;
  rejections: number;
}

export interface RoomLimits {
  roomTtlMs: number;
  sessionTtlMs: number;
  reconnectGraceMs: number;
  maxRooms: number;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: ErrorCode };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: ErrorCode): Result<T> => ({ ok: false, error });

export interface ClosedRoom {
  room: Room;
  reason: RoomClosedReason;
}

/** In-memory room registry. Nothing here is ever written to disk. */
export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly codes = new Map<string, string>();

  constructor(
    private readonly limits: RoomLimits,
    private readonly now: () => number = Date.now,
  ) {}

  get size(): number {
    return this.rooms.size;
  }

  create(socketId: string, device: string): Result<{ room: Room; token: string }> {
    if (this.rooms.size >= this.limits.maxRooms) return fail("server_busy");
    let code = generateRoomCode();
    while (this.codes.has(code)) code = generateRoomCode();
    const token = generateToken();
    const room: Room = {
      id: generateRoomId(),
      code,
      expiresAt: this.now() + this.limits.roomTtlMs,
      host: { socketId, device, disconnectedAt: null, tokenHash: hash(token) },
      guest: null,
      rejections: 0,
    };
    this.rooms.set(room.id, room);
    this.codes.set(code, room.id);
    return ok({ room, token });
  }

  get(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  private find(ref: { roomId?: string; code?: string }): Result<Room> {
    const id = ref.roomId ?? (ref.code ? this.codes.get(ref.code) : undefined);
    const room = id ? this.rooms.get(id) : undefined;
    if (!room) return fail("room_not_found");
    if (room.expiresAt <= this.now()) return fail("room_expired");
    return ok(room);
  }

  requestJoin(
    ref: { roomId?: string; code?: string },
    socketId: string,
    device: string,
  ): Result<{ room: Room; guest: Guest }> {
    const found = this.find(ref);
    if (!found.ok) return found;
    const room = found.value;
    // One receiver per room: a pending or approved guest blocks everyone else.
    if (room.guest || room.rejections >= MAX_REJECTIONS) return fail("room_busy");
    const guest: Guest = {
      socketId,
      device,
      disconnectedAt: null,
      tokenHash: null,
      requestId: generateRequestId(),
      approved: false,
    };
    room.guest = guest;
    return ok({ room, guest });
  }

  decide(
    roomId: string,
    socketId: string,
    requestId: string,
    accept: boolean,
  ): Result<{ room: Room; guest: Guest; token: string | null }> {
    const room = this.rooms.get(roomId);
    if (!room || room.host.socketId !== socketId) return fail("unauthorized");
    const guest = room.guest;
    if (!guest || guest.approved || guest.requestId !== requestId) return fail("peer_unavailable");
    if (room.expiresAt <= this.now()) return fail("room_expired");
    if (!accept) {
      room.guest = null;
      room.rejections += 1;
      return ok({ room, guest, token: null });
    }
    const token = generateToken();
    guest.approved = true;
    guest.tokenHash = hash(token);
    room.expiresAt = this.now() + this.limits.sessionTtlMs;
    return ok({ room, guest, token });
  }

  /** Re-attaches a member after its socket dropped. Requires the member's secret token. */
  resume(roomId: string, role: Role, token: string, socketId: string): Result<{ room: Room; replaced: string | null }> {
    const found = this.find({ roomId });
    if (!found.ok) return found;
    const room = found.value;
    const member = role === "host" ? room.host : room.guest;
    if (!member?.tokenHash || !timingSafeEqual(member.tokenHash, hash(token))) return fail("unauthorized");
    const replaced = member.socketId && member.socketId !== socketId ? member.socketId : null;
    member.socketId = socketId;
    member.disconnectedAt = null;
    return ok({ room, replaced });
  }

  /** True only when both members are connected and the host has approved the guest. */
  isPaired(room: Room): boolean {
    return Boolean(room.guest?.approved && room.guest.socketId && room.host.socketId);
  }

  disconnect(roomId: string, socketId: string): { room: Room; role: Role; droppedRequest: Guest | null } | null {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    if (room.host.socketId === socketId) {
      room.host.socketId = null;
      room.host.disconnectedAt = this.now();
      return { room, role: "host", droppedRequest: null };
    }
    const guest = room.guest;
    if (guest?.socketId !== socketId) return null;
    if (!guest.approved) {
      room.guest = null;
      return { room, role: "guest", droppedRequest: guest };
    }
    guest.socketId = null;
    guest.disconnectedAt = this.now();
    return { room, role: "guest", droppedRequest: null };
  }

  remove(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    this.codes.delete(room.code);
    this.rooms.delete(roomId);
  }

  /** Removes expired and abandoned rooms and reports them so peers can be told. */
  sweep(): ClosedRoom[] {
    const time = this.now();
    const gone = (member: Member): boolean =>
      member.disconnectedAt !== null && time - member.disconnectedAt >= this.limits.reconnectGraceMs;
    const closed: ClosedRoom[] = [];
    for (const room of this.rooms.values()) {
      let reason: RoomClosedReason | null = null;
      if (room.expiresAt <= time) reason = "expired";
      else if (gone(room.host)) reason = "host_left";
      else if (room.guest && gone(room.guest)) reason = "peer_left";
      if (reason) closed.push({ room, reason });
    }
    for (const { room } of closed) this.remove(room.id);
    return closed;
  }
}
