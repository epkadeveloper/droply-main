import { expect, test } from "@playwright/test";
import { createShare, payload } from "./helpers";

const WIDTHS = [320, 375, 425, 768, 1024, 1440];
const PAGES = ["/", "/send", "/receive", "/how-it-works", "/privacy", "/share/ZZZZ9999", "/missing"];

const overflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

for (const width of WIDTHS) {
  test(`has no horizontal scrolling at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.locator("h1").first()).toBeVisible();
      expect(await page.evaluate(overflow), path).toBeLessThanOrEqual(0);
    }
    await createShare(page, [payload(`${"a-very-long-file-name".repeat(6)}.pdf`, 10)]);
    expect(await page.evaluate(overflow), "waiting room").toBeLessThanOrEqual(0);
  });
}

test("carries selected files from the home page and allows removing them", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Select files to share").setInputFiles([payload("first.txt", 10), payload("second.txt", 20)]);
  await expect(page).toHaveURL(/\/send$/);
  await expect(page.getByText("2 files")).toBeVisible();
  await page.getByRole("button", { name: "Remove first.txt" }).click();
  await expect(page.getByText("1 file", { exact: true })).toBeVisible();
});

test("accepts dropped files", async ({ page }) => {
  await page.goto("/send");
  await expect(page.getByTestId("dropzone")).toBeVisible();
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["hello"], "dropped.txt"));
    return transfer;
  });
  await page.getByTestId("dropzone").dispatchEvent("drop", { dataTransfer: data });
  await expect(page.getByText("dropped.txt")).toBeVisible();
});

test("publishes SEO metadata and keeps share rooms out of search", async ({ page, request }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("DROPly — Free Fast & Private File Sharing");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /^Share files instantly/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /localhost:3100/);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /og-image\.png/);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
  await expect(page.locator('meta[name="author"]')).toHaveAttribute("content", "Muhammed Suhaib Pottayil");
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.getByText("Created by Muhammed Suhaib Pottayil")).toBeVisible();
  expect(JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!)["@type"]).toBe("WebApplication");

  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /share/");
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/privacy");
  expect(sitemap).not.toContain("/share/");
  const share = await request.get("/share/ZZZZ9999");
  expect(share.headers()["x-robots-tag"]).toContain("noindex");
  expect(share.headers()["referrer-policy"]).toBe("no-referrer");
  expect(await share.text()).toContain('content="noindex, nofollow');

  for (const path of ["/manifest.webmanifest", "/favicon.ico", "/icons/icon-512.png", "/og-image.png", "/api/health"]) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
  expect(await (await request.get("/api/config")).text()).not.toMatch(/turn|credential|secret/i);
});

test("remembers the chosen theme", async ({ page }) => {
  await page.goto("/");
  const dark = () => page.evaluate(() => document.documentElement.classList.contains("dark"));
  expect(await dark()).toBe(false);
  await page.getByRole("button", { name: /Switch between light and dark/ }).click();
  expect(await dark()).toBe(true);
  await page.reload();
  expect(await dark()).toBe(true);
});

test("loads without console errors", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  for (const path of ["/", "/send", "/receive", "/how-it-works", "/privacy"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(problems).toEqual([]);
});
