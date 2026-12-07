# DROPly

**Share files. Simply.** A browser-based, peer-to-peer file-sharing app. No accounts, no installation, no file storage on a server.

**Open → Connect → Share → Done.**

| Home | Dark mode | Share screen |
| --- | --- | --- |
| ![Home](docs/screenshots/home.png) | ![Dark](docs/screenshots/home-dark.png) | ![Share](docs/screenshots/share.png) |

| Review | Progress | Complete |
| --- | --- | --- |
| ![Review](docs/screenshots/receive-review.png) | ![Progress](docs/screenshots/receive-progress.png) | ![Complete](docs/screenshots/receive-complete.png) |

## Features

- Send one or many files; join by QR code, link or 8-character room code
- Sender approves each receiver; file names are shown only after approval, over the peer connection
- Chunked transfer with two-level backpressure; sender memory use does not grow with file size
- Streams straight to disk with the File System Access API; IndexedDB fallback elsewhere
- Automatic reconnection and resume while both pages stay open
- Real progress (bytes confirmed as stored), speed and time remaining
- Direct/relay indicator and a matching security code on both screens
- STUN plus optional TURN with expiring credentials
- Light and dark themes, responsive from 320px, keyboard and screen-reader support
- SEO metadata, sitemap, robots, structured data, installable web app manifest

## Technology

Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS 4 · Lucide · Zustand (file selection only) · Zod · qrcode.react · WebRTC · Socket.IO · Vitest · Playwright

## Architecture

```mermaid
flowchart LR
  subgraph P["One port: server.ts"]
    W["Next.js app<br/>pages + /api"]
    G["Signaling<br/>/socket.io/, in memory"]
  end
  S[Sender browser] -- "page + /api/config" --> W
  R[Receiver browser] -- "page + /api/config" --> W
  S <-- "WSS: rooms, approval, SDP, ICE" --> G
  R <-- WSS --> G
  S <== "Encrypted WebRTC data channel: file names and bytes" ==> R
  S -. "only if direct fails" .-> T[TURN relay]
  T -.-> R
```

The web app and signaling share one Node process and one port. Files never pass through either. See [ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quick start

Requires Node.js 22.12 or newer. Everything runs on **one port** (3000).

```bash
npm install
cp .env.example .env     # optional; every value has a default (Windows: copy .env.example .env)
npm run dev
```

Open <http://localhost:3000>. The web app and the signaling service run together in one process (`server.ts`), on the same port. To try it on one computer, send in one window and open the link in another.

For production:

```bash
npm run build
npm start
```

### Testing from a phone on your Wi-Fi

Run `npm run dev` (or `npm run build && npm start`). The terminal prints this computer's network addresses, for example `http://192.168.1.20:3000`. Open that address on both devices. No extra settings are needed. If the phone can't load the page, allow Node.js through your computer's firewall.

Over plain HTTP, browsers disable the security code, native sharing, wake lock and direct disk saving. Use HTTPS to test those.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Web app and signaling on port 3000, with hot reload |
| `npm run build` | Production build (web app and `dist/server.js`) |
| `npm start` | Production server on port 3000 (`PORT` changes it) |
| `npm run typecheck` | TypeScript for both packages |
| `npm run lint` | ESLint, zero warnings allowed |
| `npm run test` | Unit and integration tests |
| `npm run test:e2e` | Builds, starts the server and runs browser tests |
| `npm run check` | Typecheck, lint, tests and the production build |
| `npm run test:large -- 1024 filesystem` | Measured large-file transfer (after building) |

Browser tests need a Chromium: `npx playwright install chromium`, or set `PLAYWRIGHT_CHROMIUM_PATH` to an installed one.

## Environment

Every variable is explained in [.env.example](.env.example). `NEXT_PUBLIC_*` values are fixed when the web app is built. TURN secrets stay on the server and are never sent to the browser.

## Deployment

Simplest: one Node.js service on any host that runs a long-lived process (Render, Railway, Fly.io, a VPS, Docker). To use Vercel or Hostinger web/cloud hosting (no inbound WebSockets there), deploy the website there and the small signaling service (`services/signaling`) on Render or Railway, then set `NEXT_PUBLIC_SIGNALING_URL` on the website host. TURN from a managed provider or coturn. Steps and troubleshooting: [DEPLOYMENT.md](docs/DEPLOYMENT.md).

## How the WebRTC transfer works

The sender creates an offer after approving the receiver; the signaling service relays offer, answer and ICE candidates. On the data channel the sender announces a manifest, the receiver accepts, and files are sent as numbered binary chunks that the receiver acknowledges after storing them. Details: [WEBRTC.md](docs/WEBRTC.md).

## TURN setup

Without TURN, some network pairs (corporate, school, hotel, some mobile carriers) cannot connect at all. Set `TURN_URL` and `TURN_SECRET` in `.env` (or the host's environment). Relayed transfers consume the relay's bandwidth, which providers usually bill.

## Large files

Measured on the development machine (2 CPU cores, two headless Chromium instances, loopback network, checksums compared):

| Size | Saving method | Time | Result |
| --- | --- | --- | --- |
| 100 MiB | File System Access / IndexedDB | 4 s / 5 s | Match |
| 1 GiB | File System Access / IndexedDB | 50 s / 44 s | Match |
| 3 GiB | File System Access / IndexedDB | 141 s / 132 s | Match |

Peak resident memory stayed between 0.65 and 0.75 GiB per browser (summed over its processes) at 100 MiB, 1 GiB and 3 GiB. The "File System Access" runs write to the browser's origin-private file system because automation cannot operate the native save dialog. These figures do **not** predict speed on real networks, and they say nothing about Firefox, Safari, iOS or Android, which were not tested.

Practical limits depend on the receiver:

- **Desktop Chrome / Edge:** choose "choose where to save" for large files; they stream to disk.
- **Firefox, Safari, mobile:** data is stored by the browser first, then saved. You may need roughly twice the file size free, storage quotas apply, and private browsing is very restricted.
- **iPhone / iPad:** large transfers may fail if Safari is backgrounded, the screen locks, or space runs short.

## Security and privacy

Random 128-bit room IDs, one approved receiver per share, hashed per-role tokens, schema validation, rate limits, origin checks and a Content-Security-Policy. WebRTC does not remove every privacy risk: peers can learn each other's IP addresses, and you trust the signaling operator for connection setup. See [SECURITY.md](docs/SECURITY.md).

## Browser compatibility

Designed for current Chrome, Edge, Firefox and Safari on Windows, macOS, Linux, Android, iOS and iPadOS, using feature detection. **Automated tests have run only in Chromium on Linux.** Use the checklist in [TESTING.md](docs/TESTING.md) before relying on other combinations.

## Known limitations

- Both pages must stay open. Reloading, closing or navigating away ends the share; resume does not survive it.
- The browser Back button inside the app leaves the transfer without a warning.
- One receiver per share.
- Folders cannot be shared; select the files inside them.
- Integrity relies on WebRTC's reliable encrypted transport plus chunk order and size checks; there is no whole-file checksum.
- If a transfer is cancelled or fails, files held in browser storage are discarded. Files already written to disk stay.
- Rooms are kept in the server's memory: run exactly one instance. A restart ends pending shares.
- The one-port server needs a host that runs a long-lived Node.js process and accepts WebSockets. On Vercel and Hostinger web/cloud hosting, signaling must run on a separate host.
- Production builds use webpack (`next build --webpack`) so they also work on build servers with an old Linux (such as Hostinger's).
- No offline or local-network-only mode. No service worker.
- The Content-Security-Policy allows inline scripts, which Next.js static pages require.
- No malware scanning.

---

Created by Muhammed Suhaib Pottayil.
