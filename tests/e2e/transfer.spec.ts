import { expect, test } from "@playwright/test";
import { connectPair, createShare, payload, receiverContext, saveAll, sha256 } from "./helpers";

const MIB = 1024 * 1024;

test("transfers multiple files through browser storage with matching checksums", async ({ page, browser }) => {
  const files = [payload("photo.jpg", 24 * MIB), payload("notes.txt", 17), payload("empty.dat", 0)];
  const context = await receiverContext(browser, "indexeddb");
  const receiver = await context.newPage();
  const { link } = await createShare(page, files);
  await receiver.goto(link);
  await expect(receiver.getByRole("heading", { name: "Waiting for the sender" })).toBeVisible();
  await expect(receiver.getByText("photo.jpg")).toHaveCount(0); // nothing disclosed before approval
  await page.getByRole("button", { name: "Accept", exact: true }).click();

  await expect(receiver.getByText("photo.jpg")).toBeVisible();
  await expect(receiver.getByTestId("connection")).toHaveText("Connected directly");
  const code = await receiver.getByTestId("verification").innerText();
  await expect(page.getByTestId("verification")).toHaveText(code);

  await receiver.getByRole("button", { name: "Accept and receive" }).click();
  await expect(receiver.getByRole("heading", { name: "Files received" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Transfer complete" })).toBeVisible();
  const saved = await saveAll(receiver, files.map((f) => f.name));
  for (const file of files) expect(sha256(saved.get(file.name)!)).toBe(sha256(file.buffer));
  await context.close();
});

test("streams to a chosen folder without overwriting duplicates", async ({ page, browser }) => {
  const files = [payload("a.bin", 5 * MIB), payload("b.bin", MIB + 3)];
  const context = await receiverContext(browser, "filesystem");
  const receiver = await context.newPage();
  const { link } = await createShare(page, files);
  await receiver.goto("/how-it-works");
  // An existing file with the same name must survive.
  await receiver.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const writer = await (await root.getFileHandle("a.bin", { create: true })).createWritable();
    await writer.write("keep me");
    await writer.close();
  });
  await connectPair(page, receiver, link);
  await receiver.getByRole("button", { name: "Accept and choose a folder" }).click();
  await expect(receiver.getByRole("heading", { name: "Files received" })).toBeVisible();

  const digests = await receiver.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const read = async (name: string) => {
      const data = await (await (await root.getFileHandle(name)).getFile()).arrayBuffer();
      const hash = await crypto.subtle.digest("SHA-256", data);
      return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
    };
    return {
      original: await (await (await root.getFileHandle("a.bin")).getFile()).text(),
      a: await read("a (2).bin"),
      b: await read("b.bin"),
    };
  });
  expect(digests).toEqual({ original: "keep me", a: sha256(files[0]!.buffer), b: sha256(files[1]!.buffer) });
  await context.close();
});

test("joins with the room code and shows a downloadable QR code", async ({ page, browser }) => {
  const { code, link } = await createShare(page, [payload("one.bin", 1000)]);
  expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  expect(link).toMatch(/\/share\/[A-Za-z0-9_-]{22}$/);
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
  const [qr] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download QR" }).click()]);
  expect(qr.suggestedFilename()).toMatch(/^droply-.*\.png$/);

  const context = await receiverContext(browser, "indexeddb");
  const receiver = await context.newPage();
  await receiver.goto("/");
  await receiver.getByLabel("Enter room code or sharing link").fill(code.toLowerCase());
  await receiver.getByRole("button", { name: "Join" }).click();
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await receiver.getByRole("button", { name: "Accept and receive" }).click();
  await expect(receiver.getByRole("heading", { name: "Files received" })).toBeVisible();
  await context.close();
});

test("resumes after the data channel drops mid-transfer", async ({ page, browser }) => {
  const files = [payload("resume.bin", 40 * MIB)];
  // Close the channel once, after about 8 MiB has been sent.
  await page.addInitScript(() => {
    const original = RTCDataChannel.prototype.send;
    let bytes = 0;
    let dropped = false;
    const state = window as unknown as { droppedAt?: number; sentBytes?: number };
    RTCDataChannel.prototype.send = function (this: RTCDataChannel, data: never) {
      original.call(this, data);
      const size = (data as unknown as ArrayBuffer).byteLength ?? 0;
      bytes += size;
      state.sentBytes = bytes;
      if (!dropped && bytes > 8 * 1024 * 1024) {
        dropped = true;
        state.droppedAt = bytes;
        this.close();
      }
    };
  });
  const context = await receiverContext(browser, "indexeddb");
  const receiver = await context.newPage();
  const { link } = await createShare(page, files);
  await connectPair(page, receiver, link);
  await receiver.getByRole("button", { name: "Accept and receive" }).click();
  await expect(receiver.getByRole("heading", { name: "Files received" })).toBeVisible({ timeout: 60_000 });

  const sent = await page.evaluate(() => (window as unknown as { sentBytes: number }).sentBytes);
  expect(await page.evaluate(() => (window as unknown as { droppedAt?: number }).droppedAt)).toBeGreaterThan(8 * MIB);
  // Starting over would resend everything that had gone out before the drop.
  expect(sent).toBeLessThan(files[0]!.buffer.length + 8 * MIB);
  const saved = await saveAll(receiver, ["resume.bin"]);
  expect(sha256(saved.get("resume.bin")!)).toBe(sha256(files[0]!.buffer));
  await context.close();
});

test("sender can cancel during a transfer", async ({ page, browser }) => {
  // Slow the sender down so the transfer is still running when cancelled.
  await page.addInitScript(() => {
    const original = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function (this: Blob) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return original.call(this);
    };
  });
  const context = await receiverContext(browser, "indexeddb");
  const receiver = await context.newPage();
  const { link } = await createShare(page, [payload("big.bin", 45 * MIB)]);
  await connectPair(page, receiver, link);
  await receiver.getByRole("button", { name: "Accept and receive" }).click();
  await expect(page.getByRole("progressbar", { name: "Overall transfer progress" })).toBeVisible();
  await expect(receiver.getByTestId("percent")).not.toHaveText("0%");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Transfer cancelled" })).toBeVisible();
  await expect(receiver.getByRole("heading", { name: "Transfer cancelled" })).toBeVisible();
  await context.close();
});

test("receiver can decline the files", async ({ page, browser }) => {
  const context = await receiverContext(browser, "indexeddb");
  const receiver = await context.newPage();
  const { link } = await createShare(page, [payload("x.bin", 100)]);
  await connectPair(page, receiver, link);
  await receiver.getByRole("button", { name: "Decline" }).click();
  await expect(receiver.getByRole("heading", { name: "Transfer cancelled" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Transfer cancelled" })).toBeVisible();
  await context.close();
});

test("receiver can cancel during a transfer", async ({ page, browser }) => {
  await page.addInitScript(() => {
    const original = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function (this: Blob) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return original.call(this);
    };
  });
  const context = await receiverContext(browser, "indexeddb");
  const receiver = await context.newPage();
  const { link } = await createShare(page, [payload("big.bin", 45 * MIB)]);
  await connectPair(page, receiver, link);
  await receiver.getByRole("button", { name: "Accept and receive" }).click();
  await expect(receiver.getByTestId("percent")).not.toHaveText("0%");
  await receiver.getByRole("button", { name: "Cancel" }).click();
  await expect(receiver.getByRole("heading", { name: "Transfer cancelled" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Transfer cancelled" })).toBeVisible();
  await context.close();
});
