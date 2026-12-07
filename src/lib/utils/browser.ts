/** Feature detection and small browser helpers. Call these on the client only. */

export function isBrowserSupported(): boolean {
  return (
    typeof RTCPeerConnection === "function" &&
    typeof WebSocket === "function" &&
    typeof Blob.prototype.arrayBuffer === "function" &&
    typeof globalThis.crypto?.getRandomValues === "function"
  );
}

/** A coarse label such as "Safari on iOS". Deliberately not a fingerprint. */
export function deviceLabel(userAgent: string = navigator.userAgent, touchPoints: number = navigator.maxTouchPoints): string {
  const browser = /Edg(e|A|iOS)?\//.test(userAgent)
    ? "Edge"
    : /Firefox\/|FxiOS\//.test(userAgent)
      ? "Firefox"
      : /Chrome\/|CriOS\//.test(userAgent)
        ? "Chrome"
        : /Safari\//.test(userAgent)
          ? "Safari"
          : "Browser";
  // iPadOS reports itself as a Mac but has a touch screen.
  const system = /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)
    ? "iPadOS"
    : /iPhone|iPod/.test(userAgent)
      ? "iOS"
      : /Android/.test(userAgent)
        ? "Android"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Macintosh|Mac OS X/.test(userAgent)
            ? "macOS"
            : /Linux|X11/.test(userAgent)
              ? "Linux"
              : "device";
  return `${browser} on ${system}`;
}

export const isAppleMobile = (): boolean => /iOS|iPadOS/.test(deviceLabel());

export function randomId(bytes = 18): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...data)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Insecure contexts (for example a LAN address over http) lack the Clipboard API.
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  }
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking immediately can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Keeps the screen on during a transfer where supported. Returns a release function. */
export function keepScreenAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let released = false;
  const acquire = () => {
    if (released || document.visibilityState !== "visible") return;
    navigator.wakeLock?.request("screen").then(
      (value) => {
        if (released) void value.release();
        else lock = value;
      },
      () => undefined,
    );
  };
  document.addEventListener("visibilitychange", acquire);
  acquire();
  return () => {
    released = true;
    document.removeEventListener("visibilitychange", acquire);
    void lock?.release().catch(() => undefined);
  };
}
