# Deployment

DROPly is **one Node.js service on one port**: `server.ts` serves the web app and the signaling WebSocket (`/socket.io/`) together. Deploy it anywhere that runs a long-lived Node process — Render, Railway, Fly.io, a VPS or Docker. Deploy over HTTPS only.

Serverless hosts such as Vercel or Netlify cannot run it: they do not keep WebSocket connections or in-memory rooms alive.

Example domain: `https://droply.example`.

## 1. Build and start

Use the **repository root** (the workspace lockfile and `shared/` live there). Node.js 22.12 or newer.

- Build: `npm ci --include=dev && npm run build`
- Start: `npm start`
- Port: the `PORT` variable (Render and Railway set it for you; default 3000)
- Health check path: `/api/health`
- Instances: **exactly one** (rooms are in memory)

Environment (set before building, because `NEXT_PUBLIC_*` values are fixed at build time):

```
NEXT_PUBLIC_APP_URL=https://droply.example
TRUST_PROXY_HOPS=1
TURN_URL=turn:turn.droply.example:3478,turns:turn.droply.example:5349?transport=tcp
TURN_SECRET=<long random secret>
```

`ALLOWED_ORIGINS` is not needed: pages served by this server may always connect to its signaling. `TRUST_PROXY_HOPS` must equal the number of proxies in front of the service. Too low and all users share one rate limit; too high and clients can forge their address. Free tiers that sleep add a start-up delay and lose rooms.

Every variable is described in [.env.example](../.env.example).

## 2. VPS with nginx

Run `npm start` under systemd or another process manager, then proxy with WebSocket upgrade:

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_read_timeout 120s;
}
```

`proxy_set_header Host $host` matters: the WebSocket origin check compares the page's origin with the host the request was addressed to. Add TLS (for example with Certbot); the browser then uses `wss://` automatically.

## 3. Split deployment (optional)

To run signaling on its own host instead, start `services/signaling` (`npm run build -w @droply/signaling`, then `npm run start -w @droply/signaling`) with `ALLOWED_ORIGINS=https://droply.example`, and build the web app with `NEXT_PUBLIC_SIGNALING_URL=https://signal.droply.example`. The one-port server still serves the web app.

## 4. TURN

**Managed provider:** set `TURN_URL` plus either the provider's shared secret (`TURN_SECRET`, coturn REST scheme) or its fixed `TURN_USERNAME` / `TURN_CREDENTIAL`. Providers whose credentials must be fetched from their own API are not supported without extending `services/signaling/src/ice.ts`.

**coturn:** generate a secret with `openssl rand -base64 48`, use the same value in both places.

```
listening-port=3478
tls-listening-port=5349
fingerprint
use-auth-secret
static-auth-secret=<TURN_SECRET>
realm=turn.droply.example
cert=/etc/letsencrypt/live/turn.droply.example/fullchain.pem
pkey=/etc/letsencrypt/live/turn.droply.example/privkey.pem
min-port=49160
max-port=49660
no-cli
no-multicast-peers
# Stop the relay from being used to reach your private network.
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
total-quota=100
user-quota=12
```

If the server is behind NAT, also set `external-ip`. Open 3478 (TCP/UDP), 5349 (TCP) and the relay port range (UDP).

TURN bandwidth costs money: a relayed 1 GB file uses roughly 1 GB in and 1 GB out at the relay.

The signaling service is not file storage and needs very little bandwidth.

## After deploying

1. `curl https://droply.example/api/health`.
2. Transfer a file between two networks (Wi-Fi to mobile data).
3. To prove TURN works, test your TURN URL and credentials with the WebRTC "Trickle ICE" sample and look for `relay` candidates.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| "Can't reach the connection service" | Started with `npm start` (not `next start`); the proxy forwards `Upgrade` and keeps the `Host` header; `NEXT_PUBLIC_SIGNALING_URL` is unset |
| WebSocket 400/403 | Origin mismatch: the proxy rewrites `Host` (set `proxy_set_header Host $host`, or use `TRUST_PROXY_HOPS` with `X-Forwarded-Host`), or does not forward `Upgrade` |
| "Too many attempts" for many users | `TRUST_PROXY_HOPS` |
| Works on one Wi-Fi only | TURN missing, ports closed or wrong secret |
| "Port 3000 is already in use" | Another program uses the port; stop it or set `PORT` |
| Service exits at start | Read the message: usually TURN credentials missing |
