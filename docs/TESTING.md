# Testing

## Automated

```bash
npm run typecheck && npm run lint && npm run test
npm run build
npm run test:e2e
```

| Suite | Covers |
| --- | --- |
| `tests/unit` | Peer connection ordering, room IDs, expiry, authorisation, cleanup, rate limits, TURN credentials, chunk maths and ordering, metadata and file-name validation, progress, transfer engine (backpressure, resume, cancel, errors, stall) over an in-memory channel |
| `tests/integration` | Real signaling server with real clients: create, join, approve, reject, relay, authorisation, resume, disconnect, expiry, limits, origin check; one-port mode sharing an HTTP server |
| `tests/e2e` | Two Chromium contexts with real WebRTC: checksummed transfers (both saving methods), multiple and empty files, room code, QR download, resume, cancel, decline, error screens, 320–1440px overflow, SEO, theme, console errors |

In browser tests the native save dialogs are replaced by the origin-private file system, and interruptions are simulated by closing the data channel.

## Last recorded run

26 November 2026, Linux, Node 22: typecheck, lint and both production builds passed; 70 unit and integration tests passed; the 24 browser tests passed 5 times in a row (120 of 120) in Chromium.

That run predates the move to a single port (`server.ts`). The one-port tests (`tests/unit/one-port.test.ts`, `tests/integration/one-port.test.ts`) and the updated browser-test setup have not been run yet; run `npm run check` and `npm run test:e2e` and record the result here.

## Large files

```bash
npm run build
npm run test:large -- 3072 filesystem
npm run test:large -- 3072 indexeddb
```

Needs about three times the file size in free disk space. `LARGE_TEST_DIR` changes the working folder. The script uses port 3000. Recorded results are in the README.

## Not covered by automation

Firefox, Safari/WebKit, Edge, any phone or tablet, real networks, TURN relaying, native save dialogs, the share sheet, camera QR scanning, PWA installation and screen-reader behaviour.

## Manual checklist

Nothing below has been executed yet. Deploy over HTTPS, then record results.

| # | Scenario | Result |
| --- | --- | --- |
| 1 | Windows (Chrome/Edge) → Android (Chrome) | ☐ |
| 2 | Windows → iPhone (Safari) | ☐ |
| 3 | Mac (Safari) → Windows (Firefox) | ☐ |
| 4 | Linux → Android (Firefox) | ☐ |
| 5 | iPad → Mac | ☐ |
| 6 | Same Wi-Fi: shows "Connected directly" | ☐ |
| 7 | Different networks (Wi-Fi ↔ mobile data) | ☐ |
| 8 | Restrictive network with TURN: shows "through relay" | ☐ |
| 9 | 100 MB, 500 MB, 1 GB, 2 GB, 3 GB per receiving device | ☐ |
| 10 | Turn Wi-Fi off and on mid-transfer: resumes, file opens correctly | ☐ |
| 11 | Background the phone browser mid-transfer | ☐ |
| 12 | Phone sender switches apps to share the link, then returns | ☐ |
| 13 | Scan QR with the system camera | ☐ |
| 14 | Install as an app; native share button | ☐ |
| 15 | Keyboard only and a screen reader through a whole transfer | ☐ |

For each large transfer compare checksums: `sha256sum` (Linux), `shasum -a 256` (macOS), `Get-FileHash` (Windows).
