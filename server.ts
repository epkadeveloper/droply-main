/**
 * DROPly on a single port.
 *
 * One Node HTTP server carries everything the browser needs:
 *   - the Next.js web app: pages, /api/config, /api/health and static files
 *   - the signaling service: Socket.IO WebSocket at /socket.io/
 *
 *   npm run dev     development with hot reload    -> http://localhost:3000
 *   npm run build   production build (web app + this server)
 *   npm start       production                     -> http://localhost:3000
 *
 * PORT changes the port (default 3000). HOST limits the network interface (default: all).
 */
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { loadConfig } from "./services/signaling/src/config";
import { requestHosts } from "./services/signaling/src/origin";
import { attachSignaling } from "./services/signaling/src/server";
import { contentSecurityPolicy } from "./src/config/csp";

const dev = process.argv.includes("--dev");
const mode = dev ? "development" : "production";

// Decided before Next.js and React load: both pick their build from NODE_ENV.
Object.assign(process.env, { NODE_ENV: mode });
loadEnvFiles(process.cwd());

/** Same files and order as Next.js. Earlier files win; real environment variables win over files. */
function loadEnvFiles(dir: string): void {
  for (const name of [`.env.${mode}.local`, ".env.local", `.env.${mode}`, ".env"]) {
    const file = join(dir, name);
    if (existsSync(file)) process.loadEnvFile(file);
  }
}

function localUrls(port: number, host: string | undefined): string[] {
  if (host && host !== "0.0.0.0" && host !== "::") return [`http://${host.includes(":") ? `[${host}]` : host}:${port}`];
  const urls = [`http://localhost:${port}`];
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === "IPv4" && !net.internal) urls.push(`http://${net.address}:${port}`);
    }
  }
  return urls;
}

const config = loadConfig(process.env, { sameOrigin: true });
const port = config.port;
const host = process.env.HOST?.trim() || undefined;
const externalSignaling = process.env.NEXT_PUBLIC_SIGNALING_URL?.trim() || undefined;

// The Next.js handler is registered first; Socket.IO, attached below, takes /socket.io/
// and passes every other request on to it.
const server = createServer((req, res) => {
  // Own headers go on before Next.js starts sending the response. With an external
  // signaling service, next.config.mjs sends the policy instead.
  if (!externalSignaling) {
    res.setHeader("Content-Security-Policy", contentSecurityPolicy({ dev, hosts: requestHosts(req, config.trustProxyHops) }));
  }
  handle(req, res).catch((error: unknown) => {
    console.error(error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end("Internal Server Error");
    }
  });
});

const { default: next } = await import("next");
// httpServer lets Next.js hot reload (development) share the server's WebSocket upgrades.
const app = next({ dev, hostname: "localhost", port, httpServer: server });
const handle = app.getRequestHandler();
await app.prepare();

const signaling = attachSignaling(server, config, { sharedServer: true });

server.once("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Close the other program, or set PORT to a free port (for example PORT=4000).`);
  } else {
    console.error(error);
  }
  process.exit(1);
});

server.listen({ port, host }, () => {
  console.log(`\nDROPly is running (${mode}) - web app and signaling on port ${port}`);
  for (const url of localUrls(port, host)) console.log(`  ${url}`);
  if (config.ice.turnUrls.length === 0) {
    console.log("No TURN server configured: devices on very restrictive networks may not connect.");
  }
  if (externalSignaling) {
    console.warn(
      `NEXT_PUBLIC_SIGNALING_URL is set (${externalSignaling}): browsers will use that separate signaling service, not this port.\n` +
        "Remove it from .env and run the build again for the one-port setup.",
    );
  }
  console.log("");
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    setTimeout(() => process.exit(0), 3000).unref();
    void signaling.close().finally(() => process.exit(0));
  });
}
