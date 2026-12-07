import type { Metadata } from "next";
import { SITE } from "@/config/site";

/** Canonical, Open Graph and Twitter tags for a public page. */
export function pageMetadata(path: string, title: string, description: string = SITE.description): Metadata {
  const image = { url: "/og-image.png", width: 1200, height: 630, alt: "DROPly — Share files. Simply." };
  const fullTitle = path === "/" ? SITE.title : `${title} · ${SITE.name}`;
  return {
    title: path === "/" ? { absolute: SITE.title } : title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: SITE.name, url: path, title: fullTitle, description, images: [image] },
    twitter: { card: "summary_large_image", title: fullTitle, description, images: [image.url] },
  };
}
