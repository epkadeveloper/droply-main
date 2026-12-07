# Security and privacy

## Data exchanged

| Data | Path | Retained |
| --- | --- | --- |
| Room ID (128-bit), code (40-bit) | signaling | memory, until the room closes |
| Access tokens (256-bit) | signaling → the member | server keeps SHA-256 hashes only |
| Browser/OS label | signaling | memory, with the room |
| SDP and ICE candidates (include IP addresses) | signaling relay | not stored |
| Client IP | signaling | memory, for connection caps and rate limits |
| File names, types, sizes, bytes | data channel only | receiver's device |

The application writes no logs of rooms or addresses and has no database. Hosting providers and STUN/TURN operators may keep their own logs; web host access logs can include share link paths (which stop working when the room closes, and still require approval).

## Controls

- Room IDs and codes come from the Node CSPRNG.
- A join only creates a request; the host must approve. One receiver per room; after 5 rejections a room accepts no more requests.
- Signaling is relayed only between the approved pair, and only in the permitted direction.
- Resume needs the role's token, compared in constant time.
- Every payload is validated with strict schemas; messages are capped at 64 KiB.
- Limits per IP: connections, room creation, joins. Per socket: 600 events a minute. Global room cap.
- `Origin` is checked on the WebSocket upgrade: only pages served by the same host (plus any `ALLOWED_ORIGINS`) may connect; `*` is rejected. `X-Forwarded-Host` is trusted only when `TRUST_PROXY_HOPS` is set. A separately run signaling service refuses to start in production without `ALLOWED_ORIGINS`.
- Waiting rooms expire after 10 minutes, paired rooms after 12 hours, abandoned members after 120 s.
- Receiver validates the manifest, sanitises file names (separators, control and bidirectional characters, reserved names), and gives downloads a generic binary type so they never render in the site's origin.
- Files are never opened automatically.
- Headers: CSP (built per request by `server.ts`, allowing WebSockets only to the page's own host), `Referrer-Policy: no-referrer`, `nosniff`, `X-Frame-Options: DENY`; share pages are `noindex`.

## TURN

Relayed data stays DTLS-encrypted, but the relay sees addresses, timing and volume. With `TURN_SECRET`, approved peers receive HMAC credentials that expire; the secret never leaves the signaling service. Credentials are necessarily visible to the peers that use them. Fixed `TURN_USERNAME` / `TURN_CREDENTIAL` values do not expire and can be reused by anyone who was approved in a room; since anyone can create a room, prefer the secret.

## Remaining risks

- **Signaling trust.** A malicious operator could replace DTLS fingerprints and sit between peers. The six-digit security code exposes this only if users compare it. It is shown after connecting; the receiver can compare before accepting.
- **Link exposure.** Whoever holds the link or code can request to join. Device labels are self-reported and can be false.
- **IP disclosure** between peers on direct connections.
- **Denial of service.** In-memory limits are per instance and do not replace network-level protection. Many users behind one address share its limits.
- **Code guessing** is limited by 32^8 possibilities, per-IP limits and sender approval.
- **Inline scripts** are allowed by the CSP.
- **Content safety.** No malware scanning.

Use HTTPS and WSS in production. This project has not had an independent security audit.
