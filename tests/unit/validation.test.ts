import { describe, expect, it } from "vitest";
import { readRuntimeConfig } from "@/config/runtime";
import { manifestSchema, parseMessage, receiverMessageSchema } from "@/lib/file-transfer/messages";
import { numberedFileName, sanitizeFileName } from "@/lib/security/filename";
import { verificationCode } from "@/lib/security/verification";
import { checkLimits } from "@/lib/validation/files";
import { parseJoinInput, parseShareSegment } from "@/lib/validation/join";
import { deviceLabel } from "@/lib/utils/browser";

const file = { id: "f0", name: "a.txt", size: 2048, type: "text/plain", lastModified: 0, totalChunks: 2 };
const manifest = { type: "manifest", sessionId: "s".repeat(20), chunkSize: 1024, files: [file] };

describe("file metadata", () => {
  it("accepts a consistent manifest", () => {
    expect(manifestSchema.safeParse(manifest).success).toBe(true);
  });
  it.each([
    ["wrong chunk count", { files: [{ ...file, totalChunks: 3 }] }],
    ["negative size", { files: [{ ...file, size: -1 }] }],
    ["no files", { files: [] }],
    ["duplicate ids", { files: [file, file] }],
    ["oversized chunk", { chunkSize: 10 * 1024 * 1024 }],
    ["unknown field", { extra: true }],
  ])("rejects %s", (_label, change) => {
    expect(manifestSchema.safeParse({ ...manifest, ...change }).success).toBe(false);
  });
  it("returns null for invalid JSON", () => {
    expect(parseMessage(receiverMessageSchema, "{")).toBeNull();
  });
});

describe("file names", () => {
  it("neutralises dangerous names", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("_.._etc_passwd");
    expect(sanitizeFileName("invoice‮fdp.exe")).toBe("invoicefdp.exe");
    expect(sanitizeFileName("CON.txt")).toBe("_CON.txt");
    expect(sanitizeFileName("...")).toBe("file");
    expect(sanitizeFileName(`${"a".repeat(400)}.pdf`)).toMatch(/^a{196}\.pdf$/);
    expect(sanitizeFileName("report final (v2).pdf")).toBe("report final (v2).pdf");
  });
  it("numbers duplicates before the extension", () => {
    expect(numberedFileName("a.tar", 2)).toBe("a (2).tar");
    expect(numberedFileName("README", 3)).toBe("README (3)");
  });
});

describe("limits", () => {
  const limits = { maxFiles: 2, maxFileSizeBytes: 100, maxTotalSizeBytes: 150 };
  it("enforces count and sizes", () => {
    expect(checkLimits([], limits)).toBeTruthy();
    expect(checkLimits([{ name: "a", size: 1 }, { name: "b", size: 1 }, { name: "c", size: 1 }], limits)).toMatch(/2 files/);
    expect(checkLimits([{ name: "a", size: 101 }], limits)).toMatch(/per-file/);
    expect(checkLimits([{ name: "a", size: 90 }, { name: "b", size: 90 }], limits)).toMatch(/total/);
    expect(checkLimits([{ name: "a", size: 100 }], limits)).toBeNull();
  });
  it("treats zero as unlimited and clamps configuration", () => {
    const config = readRuntimeConfig({ CHUNK_SIZE_KB: "99999", MAX_FILES: "abc" }, "http://localhost:3001");
    expect(config.chunkSizeBytes).toBe(1024 * 1024);
    expect(config.limits).toEqual({ maxFiles: 100, maxFileSizeBytes: 0, maxTotalSizeBytes: 0 });
    expect(checkLimits([{ name: "a", size: 5e12 }], config.limits)).toBeNull();
  });
});

describe("join input", () => {
  const id = "A".repeat(22);
  it("understands codes and links", () => {
    expect(parseJoinInput(" abcd-2345 ")).toEqual({ code: "ABCD2345" });
    expect(parseJoinInput(`https://droply.example/share/${id}?x=1`)).toEqual({ roomId: id });
    expect(parseShareSegment("ABCD2345")).toEqual({ code: "ABCD2345" });
  });
  it("rejects anything else", () => {
    for (const input of ["", "ABCD-234", "ABCD-234O", "https://droply.example/share/short", "hello"]) {
      expect(parseJoinInput(input)).toBeNull();
    }
  });
});

describe("device label", () => {
  it("is coarse and recognises iPadOS", () => {
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/17 Safari/605.1.15", 5)).toBe("Safari on iPadOS");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0) Chrome/130 Safari/537.36 Edg/130", 0)).toBe("Edge on Windows");
    expect(deviceLabel("Mozilla/5.0 (Android 14; Mobile; rv:130) Firefox/130", 5)).toBe("Firefox on Android");
  });
});

describe("verification code", () => {
  const a = "v=0\r\na=fingerprint:sha-256 AA:BB\r\n";
  const b = "v=0\r\na=fingerprint:sha-256 CC:DD\r\n";
  it("matches on both sides and changes with the certificates", async () => {
    const code = await verificationCode(a, b);
    expect(code).toMatch(/^\d{3} \d{3}$/);
    expect(await verificationCode(b, a)).toBe(code);
    expect(await verificationCode(a, a)).not.toBe(code);
    expect(await verificationCode("v=0", b)).toBeNull();
  });
});
