import { createHmac, randomBytes } from "node:crypto";
import type { IceServerConfig } from "../../../shared/protocol";
import type { IceSettings } from "./config";

/**
 * Builds the ICE server list handed to authorised peers only.
 * With TURN_SECRET this follows the coturn "TURN REST API" scheme, so each
 * peer receives a username/password pair that expires on its own.
 */
export function buildIceServers(settings: IceSettings, now: number = Date.now()): IceServerConfig[] {
  const servers: IceServerConfig[] = [];
  if (settings.stunUrls.length > 0) servers.push({ urls: settings.stunUrls });
  if (settings.turnUrls.length === 0) return servers;

  if (settings.turnSecret) {
    const expiry = Math.floor(now / 1000) + settings.turnTtlSeconds;
    const username = `${expiry}:${randomBytes(8).toString("hex")}`;
    const credential = createHmac("sha1", settings.turnSecret).update(username).digest("base64");
    servers.push({ urls: settings.turnUrls, username, credential });
  } else if (settings.turnUsername && settings.turnCredential) {
    servers.push({
      urls: settings.turnUrls,
      username: settings.turnUsername,
      credential: settings.turnCredential,
    });
  }
  return servers;
}
