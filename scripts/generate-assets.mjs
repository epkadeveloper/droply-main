// Regenerates the PNG icons, favicon.ico and social image from public/icons/icon.svg.
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const svg = await readFile(new URL("../public/icons/icon.svg", import.meta.url), "utf8");
const icon = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
const out = (name) => new URL(`../public/${name}`, import.meta.url);
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
const page = await browser.newPage();

async function render(width, height, body, transparent = false) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<html><body style="margin:0;width:${width}px;height:${height}px;overflow:hidden">${body}</body></html>`);
  await page.locator("img").first().evaluate((img) => img.decode());
  return page.screenshot({ omitBackground: transparent });
}
const square = (size) => render(size, size, `<img src="${icon}" width="${size}" height="${size}" alt="">`, true);

for (const size of [192, 512]) await writeFile(out(`icons/icon-${size}.png`), await square(size));
const padded = (size, scale) =>
  render(size, size, `<div style="width:100%;height:100%;background:#5546e8;display:grid;place-items:center"><img src="${icon}" width="${size * scale}" alt=""></div>`);
await writeFile(out("icons/maskable-512.png"), await padded(512, 0.8));
await writeFile(out("icons/apple-touch-icon.png"), await padded(180, 1));

// An .ico file can wrap a PNG image directly.
const png = await square(48);
const header = Buffer.alloc(22);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);
header.writeUInt8(48, 6);
header.writeUInt8(48, 7);
header.writeUInt16LE(1, 10);
header.writeUInt16LE(32, 12);
header.writeUInt32LE(png.length, 14);
header.writeUInt32LE(22, 18);
await writeFile(out("favicon.ico"), Buffer.concat([header, png]));

await writeFile(
  out("og-image.png"),
  await render(
    1200,
    630,
    `<div style="width:1200px;height:630px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:24px;font-family:system-ui,sans-serif;color:#17172a;background:radial-gradient(900px 500px at 50% 0,#e4e0ff,#fbfbfe 75%)">
      <img src="${icon}" width="120" height="120" alt="">
      <div style="font-size:92px;font-weight:800;letter-spacing:-3px">Share files. Simply.</div>
      <div style="font-size:34px;color:#5b5b73">DROPly · Private peer-to-peer file sharing in your browser</div>
    </div>`,
  ),
);
await browser.close();
console.log("Assets written to public/");
