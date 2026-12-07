import { io, type ManagerOptions, type Socket, type SocketOptions } from "socket.io-client";
import type { Ack, ClientToServerEvents, ErrorCode, ServerToClientEvents } from "../../../shared/protocol";

export type SignalingSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** An empty URL connects to the site the page came from (one-port setup). */
export function createSignalingSocket(url: string): SignalingSocket {
  const options: Partial<ManagerOptions & SocketOptions> = {
    transports: ["websocket"],
    reconnectionDelayMax: 5000,
    autoConnect: false,
  };
  return url ? io(url, options) : io(options);
}

export class SignalingError extends Error {
  constructor(readonly code: ErrorCode | "timeout") {
    super(code);
  }
}

export const REQUEST_TIMEOUT_MS = 20_000;

/** Turns an acknowledgement into a value, rejecting on errors and timeouts. */
export function request<T>(emit: (ack: (response: Ack<T>) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new SignalingError("timeout")), REQUEST_TIMEOUT_MS);
    emit((response) => {
      clearTimeout(timer);
      if (response.ok) resolve(response.data);
      else reject(new SignalingError(response.error));
    });
  });
}
