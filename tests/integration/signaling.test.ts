import { io, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../services/signaling/src/config";
import { createSignalingServer } from "../../services/signaling/src/server";
import type { Ack, ClientToServerEvents, JoinPending, RoomCreated, ServerToClientEvents } from "../../shared/protocol";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
const ORIGIN = "http://localhost:3000";
let server: ReturnType<typeof createSignalingServer>;
let url = "";
const clients: Client[] = [];

async function startServer(env: Record<string, string> = {}) {
  server = createSignalingServer(loadConfig({ ALLOWED_ORIGINS: ORIGIN, STUN_URL: "", ...env }), 50);
  url = `http://localhost:${await server.listen(0)}`;
}

function connect(origin: string = ORIGIN): Promise<Client> {
  const socket: Client = io(url, { transports: ["websocket"], extraHeaders: { origin }, reconnection: false, forceNew: true });
  clients.push(socket);
  return new Promise((resolve, reject) => {
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

const next = <E extends keyof ServerToClientEvents>(socket: Client, event: E) =>
  new Promise<Parameters<ServerToClientEvents[E]>[0]>((resolve) => socket.once(event, resolve as never));
const ack = <T>(emit: (cb: (r: Ack<T>) => void) => void) => new Promise<Ack<T>>(emit);
const unwrap = <T>(response: Ack<T>): T => {
  if (!response.ok) throw new Error(response.error);
  return response.data;
};

const create = async (host: Client) =>
  unwrap(await ack<RoomCreated>((cb) => host.emit("room:create", { device: "Chrome on Linux" }, cb)));
const join = (guest: Client, ref: { code?: string; roomId?: string }) =>
  ack<JoinPending>((cb) => guest.emit("room:join", { ...ref, device: "Safari on iOS" }, cb));

async function pair() {
  const host = await connect();
  const guest = await connect();
  const room = await create(host);
  const requested = next(host, "join:request");
  unwrap(await join(guest, { code: room.code }));
  const { requestId } = await requested;
  const approved = next(guest, "join:approved");
  const hostReady = next(host, "peer:ready");
  const guestReady = next(guest, "peer:ready");
  unwrap(await ack<null>((cb) => host.emit("room:decision", { requestId, accept: true }, cb)));
  const { token } = await approved;
  await Promise.all([hostReady, guestReady]);
  return { host, guest, room, token };
}

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect();
  await server.close();
});

describe("signaling service", () => {
  it("serves a health check", async () => {
    await startServer();
    const response = await fetch(`${url}/health`);
    expect(await response.json()).toMatchObject({ status: "ok" });
    expect((await fetch(`${url}/rooms`)).status).toBe(404);
  });

  it("refuses unknown origins", async () => {
    await startServer();
    await expect(connect("https://evil.example")).rejects.toBeTruthy();
  });

  it("creates, joins, approves and relays offer, answer and ICE", async () => {
    await startServer();
    const { host, guest } = await pair();
    const offer = next(guest, "signal");
    unwrap(await ack<null>((cb) => host.emit("signal", { kind: "offer", generation: 1, sdp: "v=0" }, cb)));
    expect(await offer).toEqual({ kind: "offer", generation: 1, sdp: "v=0" });
    const answer = next(host, "signal");
    unwrap(await ack<null>((cb) => guest.emit("signal", { kind: "answer", generation: 1, sdp: "v=0" }, cb)));
    expect((await answer).kind).toBe("answer");
    const ice = next(host, "signal");
    unwrap(await ack<null>((cb) => guest.emit("signal", { kind: "ice", generation: 1, candidate: { candidate: "c" } }, cb)));
    expect((await ice).kind).toBe("ice");
  });

  it("blocks signaling before approval and in the wrong direction", async () => {
    await startServer();
    const host = await connect();
    const guest = await connect();
    const room = await create(host);
    unwrap(await join(guest, { roomId: room.roomId }));
    const early = await ack<null>((cb) => guest.emit("signal", { kind: "restart" }, cb));
    expect(early).toEqual({ ok: false, error: "unauthorized" });
    const outsider = await connect();
    expect(await ack<null>((cb) => outsider.emit("signal", { kind: "restart" }, cb))).toEqual({ ok: false, error: "unauthorized" });
    expect(await ack<null>((cb) => guest.emit("room:decision", { requestId: "a".repeat(16), accept: true }, cb))).toEqual({
      ok: false,
      error: "unauthorized",
    });
  });

  it("rejects offers from the receiver", async () => {
    await startServer();
    const { guest } = await pair();
    const response = await ack<null>((cb) => guest.emit("signal", { kind: "offer", generation: 1, sdp: "v=0" }, cb));
    expect(response).toEqual({ ok: false, error: "unauthorized" });
  });

  it("tells the receiver about a rejection and frees the slot", async () => {
    await startServer();
    const host = await connect();
    const guest = await connect();
    const room = await create(host);
    const requested = next(host, "join:request");
    unwrap(await join(guest, { code: room.code }));
    const rejected = new Promise<void>((resolve) => guest.once("join:rejected", () => resolve()));
    const { requestId } = await requested;
    const invalid = await ack<null>((cb) => host.emit("room:decision", { requestId: "", accept: false }, cb));
    expect(invalid).toEqual({ ok: false, error: "invalid_request" });
    unwrap(await ack<null>((cb) => host.emit("room:decision", { requestId, accept: false }, cb)));
    await rejected;
    expect((await join(await connect(), { code: room.code })).ok).toBe(true);
  });

  it("notifies on disconnect and lets the receiver resume with its token", async () => {
    await startServer();
    const { host, guest, room, token } = await pair();
    const lost = new Promise<void>((resolve) => host.once("peer:disconnected", () => resolve()));
    guest.disconnect();
    await lost;
    const back = await connect();
    const bad = await ack((cb) => back.emit("room:resume", { roomId: room.roomId, role: "guest", token: "x".repeat(43) }, cb));
    expect(bad).toEqual({ ok: false, error: "unauthorized" });
    const hostReady = next(host, "peer:ready");
    const guestReady = next(back, "peer:ready");
    unwrap(await ack((cb) => back.emit("room:resume", { roomId: room.roomId, role: "guest", token }, cb)));
    await Promise.all([hostReady, guestReady]);
  });

  it("closes the room when the host leaves", async () => {
    await startServer();
    const { host, guest, room } = await pair();
    const closed = next(guest, "room:closed");
    host.emit("room:leave", () => undefined);
    expect(await closed).toEqual({ reason: "host_left" });
    expect(server.rooms.get(room.roomId)).toBeUndefined();
  });

  it("cancels a pending request when the receiver disconnects", async () => {
    await startServer();
    const host = await connect();
    const guest = await connect();
    const room = await create(host);
    const cancelled = next(host, "join:cancelled");
    const pending = unwrap(await join(guest, { code: room.code }));
    guest.disconnect();
    expect(await cancelled).toEqual({ requestId: pending.requestId });
  });

  it("expires rooms and cleans them up", async () => {
    await startServer({ ROOM_TTL_SECONDS: "30", RECONNECT_GRACE_SECONDS: "1" });
    const host = await connect();
    const room = await create(host);
    server.rooms.get(room.roomId)!.expiresAt = Date.now() - 1;
    expect(await next(host, "room:closed")).toEqual({ reason: "expired" });
    expect(server.rooms.size).toBe(0);
  });

  it("rejects unknown rooms and malformed payloads", async () => {
    await startServer();
    const client = await connect();
    expect(await join(client, { code: "ZZZZ9999" })).toEqual({ ok: false, error: "room_not_found" });
    const bad = await ack((cb) => client.emit("room:create", { device: 5 } as never, cb));
    expect(bad).toEqual({ ok: false, error: "invalid_request" });
    // Missing acknowledgement must not crash the server.
    (client.emit as (...args: unknown[]) => void)("room:create", {});
    expect((await join(client, { code: "ZZZZ9999" })).ok).toBe(false);
  });

  it("rate limits repeated join attempts", async () => {
    await startServer({ RATE_JOIN_PER_MINUTE: "3" });
    const client = await connect();
    const results = [];
    for (let i = 0; i < 4; i += 1) results.push(await join(client, { code: "ZZZZ9999" }));
    expect(results.at(-1)).toEqual({ ok: false, error: "rate_limited" });
  });

  it("limits connections per address", async () => {
    await startServer({ MAX_CONNECTIONS_PER_IP: "1" });
    await connect();
    await expect(connect()).rejects.toBeTruthy();
  });
});
