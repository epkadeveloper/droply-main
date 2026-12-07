# WebRTC and the transfer protocol

## Signaling events

| Client → server | Server → client |
| --- | --- |
| `room:create`, `room:join`, `room:decision`, `room:resume`, `room:leave`, `signal` | `join:request`, `join:cancelled`, `join:approved`, `join:rejected`, `peer:ready`, `peer:disconnected`, `signal`, `room:closed` |

`signal` carries `offer`, `answer`, `ice` or `restart`, tagged with a negotiation generation so late messages from an old attempt are ignored. Only the host may offer.

## Connection

1. Host creates a room; guest asks to join; host approves.
2. Both receive `peer:ready` with ICE servers.
3. Host creates an `ordered: true` data channel (fully reliable: no `maxRetransmits` or `maxPacketLifeTime`) and offers.
4. Candidates are trickled. An attempt times out after 30 s; a `disconnected` state gets 8 s to heal.
5. `getStats()` identifies the selected candidate pair; a `relay` candidate on either end is shown as "Connected through relay".

## Data channel protocol

Control messages are JSON strings, validated with Zod.

| Sender | Receiver |
| --- | --- |
| `manifest {sessionId, chunkSize, files[]}` | `accept {sessionId, next[]}` |
| binary chunks | `ack {fileIndex, chunks}` |
| `file-end {fileIndex}` | `file-saved {fileIndex}` |
| `complete` | `busy` (while finalising) |
| `cancel`, `fail` | `cancel`, `fail` |

Each file entry has an id, name, size, MIME type, modification time and chunk count. A binary frame is `version u8 | reserved u8 | fileIndex u16 | chunkIndex u32 | payload`.

### Chunk size

Configured by `CHUNK_SIZE_KB` (default 256). It is reduced to fit `pc.sctp.maxMessageSize` minus the 8-byte header, and fixed for the whole session.

### Backpressure

- The sender reads the file in 4 MiB slices (`File.slice`), never the whole file.
- It pauses when `bufferedAmount` exceeds 8 MiB and resumes on `bufferedamountlow` (2 MiB).
- It also pauses when 24 MiB are unacknowledged. A data channel has no receive-side backpressure, so this keeps a slow disk from filling the receiver's memory.

### Ordering and completion

The receiver accepts only the next expected chunk with the exact expected length. A file completes only after all chunks are stored and the byte count matches. The sender reports completion only after every `file-saved`.

### Timeouts

During a transfer, 30 s without progress drops the connection and starts recovery.

## Resumption

The channel is ordered and reliable, so the received chunk indexes for a file are always `0 … next-1`. After reconnecting, the receiver finishes pending writes and reports `next` per file; the sender continues from there. Both sides verify the session id, and the receiver requires an identical manifest.

Recovery: up to 4 automatic attempts (host retries after 1.5 s, guest asks after 6 s), then a Retry button. A signaling reconnect uses the room token.

**Works when** the connection drops (network change, brief outage, channel closure) and both pages remain open.

**Does not work when** either page is reloaded or closed; the receiver's browser discards the tab; the signaling room is gone (service restart, a participant absent longer than the grace period) and the peer connection is also down; or the new connection supports only smaller messages than the original.

## Saving

| Method | Used when | Notes |
| --- | --- | --- |
| File System Access: file or folder | Chromium desktop, user's choice | Streams to a temporary file committed on close; folder mode never overwrites |
| IndexedDB | otherwise | 8 MiB blocks; assembled into a Blob that references stored blocks; the user presses Save |
| Memory | IndexedDB unavailable | Refused above 200 MiB |
