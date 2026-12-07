import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

export const payload = (name: string, size: number) => ({ name, mimeType: "application/octet-stream", buffer: randomBytes(size) });
export const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

export type Receiving = "indexeddb" | "filesystem";

/**
 * "indexeddb" hides the File System Access API, as in Firefox and Safari.
 * "filesystem" keeps the real streaming writer but replaces the native picker
 * dialogs (which automation can't click) with the origin-private file system.
 */
export async function receiverContext(browser: Browser, mode: Receiving): Promise<BrowserContext> {
  const context = await browser.newContext();
  await context.addInitScript((kind) => {
    const target = window as unknown as Record<string, unknown>;
    if (kind === "indexeddb") {
      delete target.showSaveFilePicker;
      delete target.showDirectoryPicker;
    } else {
      target.showDirectoryPicker = () => navigator.storage.getDirectory();
      target.showSaveFilePicker = async ({ suggestedName }: { suggestedName: string }) =>
        (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true });
    }
  }, mode);
  return context;
}

export async function createShare(page: Page, files: Parameters<ReturnType<Page["getByLabel"]>["setInputFiles"]>[0]) {
  await page.goto("/send");
  await page.getByLabel("Select files to share").setInputFiles(files);
  await page.getByRole("button", { name: "Create share" }).click();
  const link = await page.getByRole("textbox", { name: "Sharing link" }).inputValue();
  const code = (await page.getByTestId("room-code").innerText()).trim();
  return { link, code };
}

/** Receiver opens the link, sender approves, and the receiver sees the offer. */
export async function connectPair(sender: Page, receiver: Page, link: string) {
  await receiver.goto(link);
  await sender.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(receiver.getByRole("heading", { name: "Accept these files?" })).toBeVisible();
}

export async function saveAll(receiver: Page, names: string[]): Promise<Map<string, Buffer>> {
  const saved = new Map<string, Buffer>();
  for (const name of names) {
    const [download] = await Promise.all([
      receiver.waitForEvent("download"),
      receiver.getByRole("button", { name: `Save ${name}`, exact: true }).click(),
    ]);
    saved.set(name, await readFile(await download.path()));
  }
  return saved;
}
