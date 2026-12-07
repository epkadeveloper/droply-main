// Captures the README screenshots. Needs the app running on port 3000 (npm run build && npm start).
import { mkdir } from "node:fs/promises";
import { chromium, devices } from "@playwright/test";

const WEB = "http://localhost:3000";
await mkdir("docs/screenshots", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  args: ["--disable-features=WebRtcHideLocalIpsWithMdns"],
});
const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const phone = await browser.newContext({ ...devices["Pixel 7"] });
await phone.addInitScript(() => {
  delete window.showSaveFilePicker;
  delete window.showDirectoryPicker;
  // Slowed so a progress screen can be captured.
  const write = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    const until = performance.now() + 120;
    while (performance.now() < until);
    return write.apply(this, args);
  };
});
const shot = (page, name, fullPage = false) => page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage });

const sender = await desktop.newPage();
await sender.goto(WEB);
await shot(sender, "home");
await sender.getByRole("button", { name: /Switch between/ }).click();
await sender.mouse.move(0, 0);
await sender.waitForTimeout(600); // let colour transitions finish
await shot(sender, "home-dark");
await sender.getByRole("button", { name: /Switch between/ }).click();
await sender.waitForTimeout(600);
await sender.getByLabel("Select files to share").setInputFiles([
  { name: "Holiday video.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(40 * 1024 * 1024) },
  { name: "Project notes.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(240_000) },
]);
await sender.getByRole("button", { name: "Create share" }).click();
const link = await sender.getByRole("textbox", { name: "Sharing link" }).inputValue();
await shot(sender, "share", true);
const receiver = await phone.newPage();
await receiver.goto(link);
await sender.getByRole("button", { name: "Accept", exact: true }).click();
await receiver.getByRole("button", { name: "Accept and receive" }).waitFor();
await shot(receiver, "receive-review", true);
await receiver.getByRole("button", { name: "Accept and receive" }).click();
await receiver.getByTestId("percent").filter({ hasText: /^([2-7]\d)%$/ }).waitFor();
await shot(receiver, "receive-progress", true);
await receiver.getByRole("heading", { name: "Files received" }).waitFor({ timeout: 60_000 });
await shot(receiver, "receive-complete", true);
await browser.close();
