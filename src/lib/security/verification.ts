/**
 * Derives a short code from both DTLS certificate fingerprints. Both devices
 * show the same number when they are connected to each other. Comparing it
 * detects a signaling server that tried to sit in the middle.
 */
export async function verificationCode(localSdp: string, remoteSdp: string): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null; // Requires a secure context.
  const fingerprints = [localSdp, remoteSdp].map((sdp) =>
    [...sdp.matchAll(/^a=fingerprint:(\S+ \S+)\s*$/gim)]
      .map((match) => match[1]!.toLowerCase())
      .sort()
      .join(";"),
  );
  if (fingerprints.some((value) => value === "")) return null;
  const input = new TextEncoder().encode(fingerprints.sort().join("|"));
  const digest = new DataView(await crypto.subtle.digest("SHA-256", input));
  const digits = String(digest.getUint32(0) % 1_000_000).padStart(6, "0");
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}
