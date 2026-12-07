import { isRoomId, normalizeRoomCode } from "../../../shared/protocol";

export type RoomRef = { roomId: string } | { code: string };

/** Understands a room code, a sharing link or a /share/... path. */
export function parseJoinInput(input: string): RoomRef | null {
  const value = input.trim();
  const code = normalizeRoomCode(value);
  if (code) return { code };
  const match = /\/share\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/.exec(value);
  const roomId = match?.[1];
  return roomId && isRoomId(roomId) ? { roomId } : null;
}

/** Path segment of /share/[roomId], which may be an id or a short code. */
export function parseShareSegment(segment: string): RoomRef | null {
  if (isRoomId(segment)) return { roomId: segment };
  const code = normalizeRoomCode(segment);
  return code ? { code } : null;
}
