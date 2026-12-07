import { loadConfig } from "./config";
import { createSignalingServer } from "./server";

const config = loadConfig(process.env);
const server = createSignalingServer(config);
const port = await server.listen();
console.log(`DROPly signaling listening on port ${port}`);
console.log(`Allowed origins: ${config.allowedOrigins.join(", ")}`);
if (config.ice.turnUrls.length === 0) {
  console.warn("No TURN server configured: transfers across restrictive networks may fail.");
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
