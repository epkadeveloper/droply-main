import { expect, test } from "@playwright/test";
import { createShare, payload, receiverContext } from "./helpers";

test("sender can reject a receiver and keep sharing", async ({ page, browser }) => {
  const context = await receiverContext(browser, "indexeddb");
  const receiver = await context.newPage();
  const { link } = await createShare(page, [payload("x.bin", 100)]);
  await receiver.goto(link);
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(receiver.getByRole("heading", { name: "Request declined" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Scan to receive" })).toBeVisible();
  await context.close();
});

test("only one receiver can use a share", async ({ page, browser }) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  const { link } = await createShare(page, [payload("x.bin", 100)]);
  await (await first.newPage()).goto(link);
  await expect(page.getByRole("heading", { name: "Connection request" })).toBeVisible();
  const other = await second.newPage();
  await other.goto(link);
  await expect(other.getByRole("heading", { name: "This share is taken" })).toBeVisible();
  await first.close();
  await second.close();
});

test("receiver is told when the sender leaves", async ({ page, browser }) => {
  const context = await browser.newContext();
  const receiver = await context.newPage();
  const { link } = await createShare(page, [payload("x.bin", 100)]);
  await receiver.goto(link);
  await expect(receiver.getByRole("heading", { name: "Waiting for the sender" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(receiver.getByRole("heading", { name: "The sender disconnected" })).toBeVisible();
  await context.close();
});

test("shows clear errors for unknown and invalid rooms", async ({ page }) => {
  await page.goto("/share/ZZZZ9999");
  await expect(page.getByRole("heading", { name: "Share not found" })).toBeVisible();
  await page.goto("/share/not-a-room");
  await expect(page.getByRole("heading", { name: "That code doesn't look right" })).toBeVisible();
  await page.goto("/receive");
  await page.getByLabel("Enter room code or sharing link").fill("nope");
  await page.getByRole("button", { name: "Join" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Room codes have 8" })).toBeVisible();
});

test("reports an unreachable connection service", async ({ page }) => {
  await page.route("**/api/config", async (route) => {
    const response = await route.fetch();
    // Port 9 refuses connections, but the page's security policy blocks it too: both mean "unreachable".
    await route.fulfill({ response, json: { ...(await response.json()), signalingUrl: "http://localhost:9" } });
  });
  await page.goto("/share/ZZZZ9999");
  await expect(page.getByRole("heading", { name: "Can't reach the connection service" })).toBeVisible({ timeout: 60_000 });
});

test("reports unsupported browsers", async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).RTCPeerConnection;
  });
  await page.goto("/send");
  await expect(page.getByText("This browser isn't supported")).toBeVisible();
});
