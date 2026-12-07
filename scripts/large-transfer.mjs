// Measures a real large-file transfer between two Chromium instances on this machine.
//
//   npm run build
//   node scripts/large-transfer.mjs <sizeMiB> <filesystem|indexeddb>
//
// Results describe this machine over loopback only. They say nothing about your
// network or about other browsers and devices.
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomFillSync } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const MIB = 1024 * 1024;
const BLOCK = 64 * MIB;
const sizeMiB = Number(process.argv[2] ?? 1024);
const mode = process.argv[3] ?? "filesystem";
if (!Number.isInteger(sizeMiB) || sizeMiB < 1 || !["filesystem", "indexeddb"].includes(mode)) {
  console.error("Usage: node scripts/large-transfer.mjs <sizeMiB> <filesystem|indexeddb>");
  process.exit(1);
}

const WEB = "http://localhost:3000";
const work = await mkdtemp(join(process.env.LARGE_TEST_DIR || tmpdir(), "droply-large-"));
const source = join(work, "payload.bin");
const cleanup = [];

async function waitFor(url) {
  for (let i = 0; i < 120; i += 1) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not start`);
}

function start(args, env) {
  const child = spawn(process.execPath, args, { env: { ...process.env, ...env }, stdio: "ignore" });
  cleanup.push(() => child.kill());
}

/** Resident memory of every process belonging to one browser profile. */
function memoryMiB(profile) {
  try {
    const rows = execFileSync("ps", ["-eo", "pid=,ppid=,rss=,args="], { maxBuffer: 16 * MIB }).toString().trim().split("\n")
      .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean);
    const tree = new Set(rows.filter((r) => r[4].includes(profile)).map((r) => r[1]));
    for (let grew = true; grew; ) {
      grew = false;
      for (const r of rows) if (!tree.has(r[1]) && tree.has(r[2])) grew = Boolean(tree.add(r[1]));
    }
    // RSS counts shared pages once per process, so this overstates the true total.
    return Math.round(rows.filter((r) => tree.has(r[1])).reduce((sum, r) => sum + Number(r[3]), 0) / 1024);
  } catch {
    return 0; // `ps` is unavailable (Windows).
  }
}

try {
  // Distinct random blocks, so misplaced data changes the digests.
  const digests = [];
  const handle = await open(source, "w");
  const buffer = Buffer.alloc(BLOCK);
  for (let written = 0; written < sizeMiB * MIB; written += BLOCK) {
    const part = buffer.subarray(0, Math.min(BLOCK, sizeMiB * MIB - written));
    randomFillSync(part);
    digests.push(createHash("sha256").update(part).digest("hex"));
    await handle.write(part);
  }
  await handle.close();

  start(["dist/server.js"], { PORT: "3000", STUN_URL: "" });
  await waitFor(`${WEB}/api/health`);
  const { signalingUrl } = await (await fetch(`${WEB}/api/config`)).json();
  if (signalingUrl !== "") {
    throw new Error(`This server points at an external signaling service (${signalingUrl}). Unset NEXT_PUBLIC_SIGNALING_URL.`);
  }

  // Persistent profiles use disk-backed storage, like a normal browser window.
  const launch = async (name) => {
    const profile = join(work, name);
    const context = await chromium.launchPersistentContext(profile, {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
      args: ["--disable-features=WebRtcHideLocalIpsWithMdns"],
    });
    cleanup.unshift(() => context.close());
    return { context, profile, page: await context.newPage() };
  };
  const sender = await launch("sender");
  const receiver = await launch("receiver");
  await receiver.context.addInitScript((kind) => {
    if (kind === "indexeddb") {
      delete window.showSaveFilePicker;
      delete window.showDirectoryPicker;
    } else {
      window.showSaveFilePicker = async ({ suggestedName }) =>
        (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true });
    }
  }, mode);

  await sender.page.goto(`${WEB}/send`);
  await sender.page.getByLabel("Select files to share").setInputFiles(source);
  await sender.page.getByRole("button", { name: "Create share" }).click();
  const link = await sender.page.getByRole("textbox", { name: "Sharing link" }).inputValue();
  await receiver.page.goto(link);
  await sender.page.getByRole("button", { name: "Accept", exact: true }).click();
  const accept = receiver.page.getByRole("button", { name: /^Accept and (choose where to save|receive)$/ });
  await accept.waitFor();

  const peak = { sender: 0, receiver: 0 };
  const sample = setInterval(() => {
    peak.sender = Math.max(peak.sender, memoryMiB(sender.profile));
    peak.receiver = Math.max(peak.receiver, memoryMiB(receiver.profile));
  }, 500);
  const started = Date.now();
  await accept.click();
  const done = receiver.page.getByRole("heading", { name: "Files received" });
  const failed = receiver.page.getByRole("heading", { name: /failed|Not enough|Can't|interrupted$/i });
  await done.or(failed).first().waitFor({ timeout: 30 * 60_000 });
  const seconds = (Date.now() - started) / 1000;
  clearInterval(sample);
  if (!(await done.isVisible())) throw new Error(`Transfer failed: ${await failed.innerText()}`);

  let received;
  if (mode === "filesystem") {
    received = await receiver.page.evaluate(async (block) => {
      const file = await (await (await navigator.storage.getDirectory()).getFileHandle("payload.bin")).getFile();
      const result = [];
      for (let at = 0; at < file.size; at += block) {
        const hash = await crypto.subtle.digest("SHA-256", await file.slice(at, at + block).arrayBuffer());
        result.push([...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join(""));
      }
      return result;
    }, BLOCK);
  } else {
    const [download] = await Promise.all([
      receiver.page.waitForEvent("download", { timeout: 10 * 60_000 }),
      receiver.page.getByRole("button", { name: "Save payload.bin" }).click(),
    ]);
    const saved = join(work, "saved.bin");
    await download.saveAs(saved);
    received = [];
    for await (const part of createReadStream(saved, { highWaterMark: BLOCK })) {
      received.push(createHash("sha256").update(part).digest("hex"));
    }
  }
  const match = JSON.stringify(received) === JSON.stringify(digests);
  console.log(JSON.stringify({
    sizeMiB, mode, seconds: Number(seconds.toFixed(1)), MiBPerSecond: Number((sizeMiB / seconds).toFixed(1)),
    checksumsMatch: match, peakRssMiB: peak,
  }));
  if (!match) process.exitCode = 1;
} finally {
  for (const task of cleanup) await task();
  await rm(work, { recursive: true, force: true });
}
