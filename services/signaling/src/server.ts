import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import type { z } from "zod";
import {
  MAX_SIGNAL_MESSAGE_BYTES,
  createRoomSchema,
  decisionSchema,
  joinRoomSchema,
  resumeSchema,
  signalSchema,
  type Ack,
  type ClientToServerEvents,
  type Role,
  type RoomClosedReason,
  type ServerToClientEvents,
} from "../../../shared/protocol";
import type { SignalingConfig } from "./config";
import { buildIceServers } from "./ice";
import { isAllowedOrigin } from "./origin";
import { RateLimiter } from "./rateLimiter";
import { RoomManager, type Room } from "./rooms";

interface SocketData {
  ip: string;
  membership: { roomId: string; role: Role } | null;
}
type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const MINUTE = 60_000;
/** Generous enough for ICE trickling, small enough to stop floods. */
const EVENTS_PER_MINUTE = 600;

export function clientIp(req: IncomingMessage, trustProxyHops: number): string {
  if (trustProxyHops > 0) {
    const header = req.headers["x-forwarded-for"];
    const chain = (Array.isArray(header) ? header.join(",") : (header ?? ""))
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    // Count from the right: entries further left can be forged by the client.
    const candidate = chain[chain.length - trustProxyHops];
    if (candidate) return candidate;
  }
  return req.socket.remoteAddress ?? "unknown";
}

export interface AttachOptions {
  sweepIntervalMs?: number;
  /**
   * The HTTP server also serves other WebSocket upgrades (Next.js hot reload in
   * development), so upgrades that are not Socket.IO's must be left alone.
   */
  sharedServer?: boolean;
}

/**
 * Adds the signaling endpoint (Socket.IO at /socket.io/) to an existing HTTP server.
 * Attach it after the server's own request handler: Socket.IO passes every other
 * request through to that handler.
 */
export function attachSignaling(http: HttpServer, config: SignalingConfig, options: AttachOptions = {}) {
  const { sweepIntervalMs = 5000, sharedServer = false } = options;
  const rooms = new RoomManager(config);
  const createLimit = new RateLimiter(config.createPerMinute, MINUTE);
  const joinLimit = new RateLimiter(config.joinPerMinute, MINUTE);
  const eventLimit = new RateLimiter(EVENTS_PER_MINUTE, MINUTE);
  const connectionsPerIp = new Map<string, number>();

  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(http, {
    transports: ["websocket"],
    serveClient: false,
    destroyUpgrade: !sharedServer,
    maxHttpBufferSize: MAX_SIGNAL_MESSAGE_BYTES,
    cors: { origin: config.allowedOrigins },
    // CORS does not apply to WebSocket upgrades, so the Origin is checked here.
    allowRequest: (req, callback) => {
      callback(null, isAllowedOrigin(req.headers.origin, req, config));
    },
  });

  io.use((socket, next) => {
    const ip = clientIp(socket.request, config.trustProxyHops);
    const count = connectionsPerIp.get(ip) ?? 0;
    if (count >= config.maxConnectionsPerIp) return next(new Error("rate_limited"));
    connectionsPerIp.set(ip, count + 1);
    socket.data = { ip, membership: null };
    socket.conn.once("close", () => {
      const left = (connectionsPerIp.get(ip) ?? 1) - 1;
      if (left <= 0) connectionsPerIp.delete(ip);
      else connectionsPerIp.set(ip, left);
    });
    next();
  });

  const send = (socketId: string | null | undefined) => (socketId ? io.to(socketId) : null);

  const announceReady = (room: Room): void => {
    if (!rooms.isPaired(room) || !room.guest) return;
    // The guest is told first so it is listening before the host sends an offer.
    send(room.guest.socketId)?.emit("peer:ready", {
      iceServers: buildIceServers(config.ice),
      peerDevice: room.host.device,
    });
    send(room.host.socketId)?.emit("peer:ready", {
      iceServers: buildIceServers(config.ice),
      peerDevice: room.guest.device,
    });
  };

  const closeRoom = (room: Room, reason: RoomClosedReason, exceptSocketId?: string): void => {
    for (const socketId of [room.host.socketId, room.guest?.socketId]) {
      if (!socketId) continue;
      const member = io.sockets.sockets.get(socketId);
      if (member) member.data.membership = null;
      if (socketId !== exceptSocketId) send(socketId)?.emit("room:closed", { reason });
    }
    rooms.remove(room.id);
  };

  io.on("connection", (socket: AppSocket) => {
    /** Registers a handler with acknowledgement, throttling and schema validation. */
    function handle<S extends z.ZodType, T>(
      schema: S,
      run: (input: z.output<S>) => Ack<T>,
    ): (payload: unknown, ack: unknown) => void {
      return (payload, ack) => {
        if (typeof ack !== "function") return;
        const reply = ack as (response: Ack<T>) => void;
        if (!eventLimit.take(socket.id)) return reply({ ok: false, error: "rate_limited" });
        const parsed = schema.safeParse(payload);
        if (!parsed.success) return reply({ ok: false, error: "invalid_request" });
        reply(run(parsed.data));
      };
    }

    socket.on(
      "room:create",
      handle(createRoomSchema, ({ device }) => {
        if (socket.data.membership) return { ok: false, error: "invalid_request" };
        if (!createLimit.take(socket.data.ip)) return { ok: false, error: "rate_limited" };
        const result = rooms.create(socket.id, device);
        if (!result.ok) return result;
        const { room, token } = result.value;
        socket.data.membership = { roomId: room.id, role: "host" };
        return { ok: true, data: { roomId: room.id, code: room.code, token, expiresAt: room.expiresAt } };
      }),
    );

    socket.on(
      "room:join",
      handle(joinRoomSchema, ({ device, ...ref }) => {
        if (socket.data.membership) return { ok: false, error: "invalid_request" };
        if (!joinLimit.take(socket.data.ip)) return { ok: false, error: "rate_limited" };
        const result = rooms.requestJoin(ref, socket.id, device);
        if (!result.ok) return result;
        const { room, guest } = result.value;
        socket.data.membership = { roomId: room.id, role: "guest" };
        send(room.host.socketId)?.emit("join:request", { requestId: guest.requestId, device });
        return {
          ok: true,
          data: { roomId: room.id, requestId: guest.requestId, expiresAt: room.expiresAt, hostDevice: room.host.device },
        };
      }),
    );

    socket.on(
      "room:decision",
      handle(decisionSchema, ({ requestId, accept }) => {
        const membership = socket.data.membership;
        if (membership?.role !== "host") return { ok: false, error: "unauthorized" };
        const result = rooms.decide(membership.roomId, socket.id, requestId, accept);
        if (!result.ok) return result;
        const { room, guest, token } = result.value;
        if (token) {
          send(guest.socketId)?.emit("join:approved", { token, expiresAt: room.expiresAt });
          announceReady(room);
        } else {
          const rejected = guest.socketId ? io.sockets.sockets.get(guest.socketId) : undefined;
          if (rejected) rejected.data.membership = null;
          send(guest.socketId)?.emit("join:rejected");
        }
        return { ok: true, data: null };
      }),
    );

    socket.on(
      "room:resume",
      handle(resumeSchema, ({ roomId, role, token }) => {
        if (socket.data.membership) return { ok: false, error: "invalid_request" };
        if (!joinLimit.take(socket.data.ip)) return { ok: false, error: "rate_limited" };
        const result = rooms.resume(roomId, role, token, socket.id);
        if (!result.ok) return result;
        const { room, replaced } = result.value;
        const stale = replaced ? io.sockets.sockets.get(replaced) : undefined;
        if (stale) {
          stale.data.membership = null;
          stale.disconnect(true);
        }
        socket.data.membership = { roomId, role };
        // Deliver after the acknowledgement so the client is ready for events.
        queueMicrotask(() => {
          if (role === "host" && room.guest && !room.guest.approved) {
            socket.emit("join:request", { requestId: room.guest.requestId, device: room.guest.device });
          }
          announceReady(room);
        });
        return { ok: true, data: { expiresAt: room.expiresAt } };
      }),
    );

    socket.on("room:leave", (ack) => {
      if (typeof ack !== "function") return;
      const membership = socket.data.membership;
      const room = membership ? rooms.get(membership.roomId) : undefined;
      if (membership && room) {
        if (membership.role === "host") {
          closeRoom(room, "host_left", socket.id);
        } else if (room.guest?.approved) {
          closeRoom(room, "peer_left", socket.id);
        } else {
          const dropped = rooms.disconnect(room.id, socket.id)?.droppedRequest;
          if (dropped) send(room.host.socketId)?.emit("join:cancelled", { requestId: dropped.requestId });
        }
      }
      socket.data.membership = null;
      ack({ ok: true, data: null });
    });

    socket.on(
      "signal",
      handle(signalSchema, (signal) => {
        const membership = socket.data.membership;
        const room = membership ? rooms.get(membership.roomId) : undefined;
        if (!membership || !room || !room.guest?.approved) return { ok: false, error: "unauthorized" };
        const own = membership.role === "host" ? room.host : room.guest;
        if (own.socketId !== socket.id) return { ok: false, error: "unauthorized" };
        // Only the host offers; only the guest answers or asks for a restart.
        const wrongDirection =
          (signal.kind === "offer" && membership.role !== "host") ||
          ((signal.kind === "answer" || signal.kind === "restart") && membership.role !== "guest");
        if (wrongDirection) return { ok: false, error: "unauthorized" };
        const peer = membership.role === "host" ? room.guest : room.host;
        if (!peer.socketId) return { ok: false, error: "peer_unavailable" };
        send(peer.socketId)?.emit("signal", signal);
        return { ok: true, data: null };
      }),
    );

    socket.on("disconnect", () => {
      const membership = socket.data.membership;
      if (!membership) return;
      const result = rooms.disconnect(membership.roomId, socket.id);
      if (!result) return;
      const { room, role, droppedRequest } = result;
      if (droppedRequest) {
        send(room.host.socketId)?.emit("join:cancelled", { requestId: droppedRequest.requestId });
      } else if (room.guest?.approved) {
        send(role === "host" ? room.guest.socketId : room.host.socketId)?.emit("peer:disconnected");
      }
    });
  });

  const sweeper = setInterval(() => {
    for (const { room, reason } of rooms.sweep()) closeRoom(room, reason);
    createLimit.sweep();
    joinLimit.sweep();
    eventLimit.sweep();
  }, sweepIntervalMs);
  sweeper.unref();

  return {
    rooms,
    /** Disconnects every client and closes the HTTP server too. */
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(sweeper);
        void io.close(() => resolve());
      }),
  };
}

/** Stand-alone signaling service on its own port (split deployments and tests). */
export function createSignalingServer(config: SignalingConfig, sweepIntervalMs = 5000) {
  const http = createServer((req, res) => {
    const healthy = req.method === "GET" && req.url === "/health";
    res.writeHead(healthy ? 200 : 404, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(healthy ? { status: "ok", uptimeSeconds: Math.round(process.uptime()) } : { status: "not_found" }));
  });
  const signaling = attachSignaling(http, config, { sweepIntervalMs });

  return {
    rooms: signaling.rooms,
    listen: (port: number = config.port) =>
      new Promise<number>((resolve, reject) => {
        http.once("error", reject);
        http.listen(port, () => {
          const address = http.address();
          resolve(typeof address === "object" && address ? address.port : port);
        });
      }),
    close: signaling.close,
  };
}
