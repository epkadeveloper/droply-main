import type { MetadataRoute } from "next";
import { SITE } from "@/config/site";

/** Public pages only. Temporary share rooms are never listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/send", "/receive", "/how-it-works", "/privacy"].map((path) => ({
    url: `${SITE.url}${path || "/"}`,
    changeFrequency: "monthly",
    priority: path === "" ? 1 : 0.6,
  }));
}
