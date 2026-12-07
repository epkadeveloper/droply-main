import { beforeEach, describe, expect, it } from "vitest";
import { MAX_REJECTIONS, RoomManager, generateRoomCode, generateRoomId } from "../../services/signaling/src/rooms";
import { isRoomId, normalizeRoomCode } from "../../shared/protocol";

let time = 0;
let rooms: RoomManager;
beforeEach(() => {
  time = 1_000_000;
  rooms = new RoomManager({ roomTtlMs: 10_000, sessionTtlMs: 100_000, reconnectGraceMs: 2000, maxRooms: 3 }, () => time);
});

function create() {
  const result = rooms.create("host", "Chrome on Linux");
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
function paired() {
  const { room, token } = create();
  const join = rooms.requestJoin({ roomId: room.id }, "guest", "Safari on iOS");
  if (!join.ok) throw new Error(join.error);
  const decision = rooms.decide(room.id, "host", join.value.guest.requestId, true);
  if (!decision.ok) throw new Error(decision.error);
  return { room, hostToken: token, guestToken: decision.value.token! };
}

describe("room identifiers", () => {
  it("generates unique, well-formed ids and codes", () => {
    const ids = new Set(Array.from({ length: 2000 }, generateRoomId));
    expect(ids.size).toBe(2000);
    expect([...ids].every(isRoomId)).toBe(true);
    for (let i = 0; i < 500; i += 1) {
      const code = generateRoomCode();
      expect(normalizeRoomCode(code)).toBe(code);
    }
  });
});

describe("expiry", () => {
  it("rejects joins after the waiting period", () => {
    const { room } = create();
    time += 10_000;
    expect(rooms.requestJoin({ code: room.code }, "g", "d")).toEqual({ ok: false, error: "room_expired" });
  });
  it("extends the lifetime once a receiver is approved", () => {
    const { room } = paired();
    expect(room.expiresAt).toBe(time + 100_000);
  });
  it("sweeps expired rooms and frees their codes", () => {
    const { room } = create();
    time += 10_001;
    expect(rooms.sweep()).toEqual([{ room, reason: "expired" }]);
    expect(rooms.size).toBe(0);
    expect(rooms.requestJoin({ code: room.code }, "g", "d")).toEqual({ ok: false, error: "room_not_found" });
  });
});

describe("authorization", () => {
  it("joins by code or id, one receiver at a time", () => {
    const { room } = create();
    expect(rooms.requestJoin({ code: room.code }, "g1", "d").ok).toBe(true);
    expect(rooms.requestJoin({ roomId: room.id }, "g2", "d")).toEqual({ ok: false, error: "room_busy" });
  });
  it("only lets the host decide", () => {
    const { room } = create();
    const join = rooms.requestJoin({ roomId: room.id }, "guest", "d");
    if (!join.ok) throw new Error();
    expect(rooms.decide(room.id, "guest", join.value.guest.requestId, true)).toEqual({ ok: false, error: "unauthorized" });
  });
  it("gives no token to a rejected receiver and caps repeated requests", () => {
    const { room } = create();
    for (let i = 0; i < MAX_REJECTIONS; i += 1) {
      const join = rooms.requestJoin({ roomId: room.id }, `g${i}`, "d");
      if (!join.ok) throw new Error();
      const decision = rooms.decide(room.id, "host", join.value.guest.requestId, false);
      expect(decision.ok && decision.value.token).toBe(null);
    }
    expect(rooms.requestJoin({ roomId: room.id }, "x", "d")).toEqual({ ok: false, error: "room_busy" });
  });
  it("resumes only with the matching role token", () => {
    const { room, hostToken, guestToken } = paired();
    rooms.disconnect(room.id, "guest");
    expect(rooms.resume(room.id, "guest", hostToken, "new")).toEqual({ ok: false, error: "unauthorized" });
    expect(rooms.resume(room.id, "host", guestToken, "new")).toEqual({ ok: false, error: "unauthorized" });
    expect(rooms.resume(room.id, "guest", guestToken, "new").ok).toBe(true);
    expect(rooms.isPaired(room)).toBe(true);
  });
  it("never lets an unapproved receiver resume", () => {
    const { room, token } = create();
    rooms.requestJoin({ roomId: room.id }, "guest", "d");
    expect(rooms.resume(room.id, "guest", token, "other").ok).toBe(false);
  });
});

describe("cleanup", () => {
  it("drops a pending request as soon as the receiver disconnects", () => {
    const { room } = create();
    rooms.requestJoin({ roomId: room.id }, "guest", "d");
    expect(rooms.disconnect(room.id, "guest")?.droppedRequest).toBeTruthy();
    expect(room.guest).toBeNull();
  });
  it("closes a room after the reconnect grace period", () => {
    const { room } = create();
    rooms.disconnect(room.id, "host");
    time += 1999;
    expect(rooms.sweep()).toEqual([]);
    time += 1;
    expect(rooms.sweep()[0]?.reason).toBe("host_left");
  });
  it("reports an approved receiver that never returns", () => {
    const { room } = paired();
    rooms.disconnect(room.id, "guest");
    time += 2000;
    expect(rooms.sweep()[0]?.reason).toBe("peer_left");
  });
  it("limits the number of rooms", () => {
    create();
    create();
    create();
    expect(rooms.create("h", "d")).toEqual({ ok: false, error: "server_busy" });
  });
});
