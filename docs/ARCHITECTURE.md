# Architecture

## Components

| Part | Location | Responsibility | Sees file data? |
| --- | --- | --- | --- |
| One-port server | `server.ts` | One HTTP server for the web app and signaling; per-request CSP | No |
| Web app | `src/` | Pages, SEO, UI, `/api/config`, `/api/health` | No |
| Signaling | `services/signaling/` | Rooms, approval, SDP/ICE relay, cleanup, ICE credentials (Socket.IO at `/socket.io/`) | No |
| Shared protocol | `shared/protocol.ts` | Event types and Zod schemas used by both | n/a |
| STUN / TURN | external | Address discovery / relay | TURN carries encrypted data |

## Source layout

```
src/app            routes (static where possible)
src/components     UI only: layout, upload (sender), receiver, transfer, common, ui
src/hooks          React glue
src/stores         file selection shared between "/" and "/send"
src/lib/session    SenderSession / ReceiverSession: UI state machines
src/lib/webrtc     Peer (one attempt) and PeerLink (negotiation and recovery)
src/lib/signaling  Socket.IO client wrapper
src/lib/file-transfer  chunking, messages, sender, receiver, progress, storage sinks
src/lib/security   file-name sanitising, verification code
src/lib/validation join input and file limits
```

Sessions are plain classes exposing `subscribe` / `getSnapshot`, consumed with `useSyncExternalStore`. Connection logic does not live in components. The transfer engine depends only on a small `TransferChannel` interface, so it is tested without a browser.

## States

- Sender: initial and files-selected (no session yet) → creating → waiting → request → connecting → awaiting-accept → transferring ⇄ interrupted → completed / cancelled / failed
- Receiver: joining → awaiting-approval → connecting → review → preparing → transferring ⇄ interrupted → completed / rejected / cancelled / failed

## Decisions

- **No room HTTP API.** Rooms live only in the signaling process, and validation happens as part of the authorised, rate-limited join. A separate "does this room exist?" endpoint would mainly help someone guessing codes, so there is no `/api/rooms`.
- **One port.** `server.ts` runs Next.js and the signaling service in one Node process, so the browser only ever talks to the site's own origin. This needs a host that runs a long-lived Node process; rooms are held in that process's memory. For Vercel or Hostinger web/cloud hosting, `services/signaling` runs on its own host and the website points at it with `NEXT_PUBLIC_SIGNALING_URL` (Vercel cannot guarantee that both peers reach the same in-memory instance; Hostinger's shared plans refuse inbound WebSockets).
- **npm workspaces** give one lockfile; the signaling build bundles the shared protocol.
- **No database.** All room state is temporary.
