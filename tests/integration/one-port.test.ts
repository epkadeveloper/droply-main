import { createServer } from "node:http";
import { io, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../services/signaling/src/config";
import { attachSignaling } from "../../services/signaling/src/server";
import type { Ack, ClientToServerEvents, RoomCreated, ServerToClientEvents } from "../../shared/protocol";

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
const clients: Client[] = [];
let close: (() => Promise<void>) | null = null;

/** A stand-in for the Next.js handler, sharing its HTTP server with signaling as server.ts does. */
async function startOnePort() {
  const http = createServer((_req, res) => res.end("web app"));
  const config = loadConfig({ NODE_ENV: "production", STUN_URL: "" }, { sameOrigin: true });
  close = attachSignaling(http, config, { sharedServer: true, sweepIntervalMs: 50 }).close;
  await new Promise<void>((resolve) => http.listen(0, resolve));
  const address = http.address();
  return `http://localhost:${typeof address === "object" && address ? address.port : 0}`;
}

function connect(url: string, origin: string): Promise<Client> {
  const socket: Client = io(url, { transports: ["websocket"], extraHeaders: { origin }, reconnection: false, forceNew: true });
  clients.push(socket);
  return new Promise((resolve, reject) => {
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect();
  await close?.();
  close = null;
});

describe("one port", () => {
  it("serves pages and signaling on the same port", async () => {
    const url = await startOnePort();
    expect(await (await fetch(`${url}/`)).text()).toBe("web app");
    const host = await connect(url, url);
    const created = await new Promise<Ack<RoomCreated>>((resolve) =>
      host.emit("room:create", { device: "Chrome on Linux" }, resolve),
    );
    expect(created.ok).toBe(true);
  });

  it("accepts its own origin without ALLOWED_ORIGINS and refuses other sites", async () => {
    const url = await startOnePort();
    await expect(connect(url, "https://evil.example")).rejects.toBeTruthy();
    await expect(connect(url, url.replace(/\d+$/, "1"))).rejects.toBeTruthy();
    await expect(connect(url, url)).resolves.toBeTruthy();
  });
});
