import type { ErrorCode } from "../../../shared/protocol";

export type AppErrorCode =
  | "room_not_found"
  | "room_expired"
  | "room_busy"
  | "invalid_code"
  | "rate_limited"
  | "server_busy"
  | "signaling_unavailable"
  | "network_offline"
  | "sender_disconnected"
  | "receiver_disconnected"
  | "connection_failed"
  | "connection_failed_no_relay"
  | "unsupported_browser"
  | "file_too_large"
  | "storage_unavailable"
  | "storage_full"
  | "permission_denied"
  | "source_unreadable"
  | "protocol_error"
  | "peer_failed"
  | "unknown";

export interface AppError {
  code: AppErrorCode;
  title: string;
  message: string;
}

const MESSAGES: Record<AppErrorCode, [title: string, message: string]> = {
  room_not_found: ["Share not found", "Check the code or link, or ask the sender to create a new share."],
  room_expired: ["This share has expired", "Shares are temporary. Ask the sender to create a new one."],
  room_busy: ["This share is taken", "Another receiver is already using it, or it no longer accepts requests. Ask the sender for a new share."],
  invalid_code: ["That code doesn't look right", "Room codes have 8 letters and numbers, like ABCD-2345. You can also paste the full sharing link."],
  rate_limited: ["Too many attempts", "Wait a minute, then try again."],
  server_busy: ["The service is busy", "No new shares can be created right now. Try again shortly."],
  signaling_unavailable: ["Can't reach the connection service", "Check your internet connection and try again. The service may be starting up or temporarily down."],
  network_offline: ["You're offline", "DROPly needs an internet connection to pair devices. Reconnect and try again."],
  sender_disconnected: ["The sender disconnected", "Ask the sender to keep DROPly open and create a new share."],
  receiver_disconnected: ["The receiver left", "Create a new share and send the new link."],
  connection_failed: ["Couldn't connect the devices", "A network or firewall blocked the connection, or the relay is unavailable. Try another Wi-Fi or mobile data, turn off VPNs, then retry."],
  connection_failed_no_relay: ["Couldn't connect the devices", "These networks don't allow a direct connection and no relay (TURN) server is configured. Put both devices on the same Wi-Fi, turn off VPNs, then retry."],
  unsupported_browser: ["This browser isn't supported", "Update to a current version of Chrome, Edge, Firefox or Safari."],
  file_too_large: ["Files exceed the limit", "Choose smaller or fewer files."],
  storage_unavailable: ["Can't store files here", "This browser can't save a transfer of this size. Leave private browsing, or use desktop Chrome or Edge."],
  storage_full: ["Not enough storage", "Free up space on this device, or receive on another device."],
  permission_denied: ["Saving wasn't allowed", "Permission to write the file was denied. Try again and choose a location."],
  source_unreadable: ["A file can no longer be read", "It may have been moved, changed or deleted. Select the files again."],
  protocol_error: ["Transfer verification failed", "The received data didn't match what was announced, so the transfer was stopped. Start a new share."],
  peer_failed: ["The other device stopped the transfer", "It may be out of space or unable to read or save a file. Check that device, then start a new share."],
  unknown: ["Something went wrong", "Try again. If it keeps happening, start a new share."],
};

export function appError(code: AppErrorCode): AppError {
  const [title, message] = MESSAGES[code];
  return { code, title, message };
}

export function fromSignalingError(code: ErrorCode): AppError {
  switch (code) {
    case "room_not_found":
    case "room_expired":
    case "room_busy":
    case "rate_limited":
    case "server_busy":
      return appError(code);
    default:
      return appError("unknown");
  }
}
