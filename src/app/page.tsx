import { ArrowDown } from "lucide-react";
import { SharingPanel } from "@/components/common/SharingPanel";
import { button } from "@/components/ui/button";
import { SITE } from "@/config/site";
import { pageMetadata } from "@/lib/utils/metadata";

export const metadata = pageMetadata("/", SITE.title);

const structuredData = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: SITE.name,
  url: SITE.url,
  description: SITE.description,
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Windows, macOS, Linux, Android, iOS, iPadOS",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  author: { "@type": "Person", name: SITE.creator },
};

export default function HomePage() {
  return (
    <div className="mx-auto max-w-4xl text-center">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, "\\u003c") }}
      />
      <section className="py-6 sm:py-10">
        <p className="inline-block rounded-full bg-accent-soft px-4 py-1.5 text-[11px] font-bold uppercase tracking-widest text-accent">
          Free peer-to-peer file sharing
        </p>
        <h1 className="mt-4 text-4xl font-extrabold tracking-tight sm:text-6xl">Share files. Simply.</h1>
        <p className="mx-auto mt-4 max-w-xl text-base text-muted sm:text-lg">
          Send files directly between devices. No accounts, no uploads, no hassle.
        </p>
        <div className="mt-6 flex flex-col items-center gap-3">
          <a href="#share" className={button("primary", "px-7 text-base")}>
            Start sharing <ArrowDown aria-hidden className="size-4" />
          </a>
          <p className="text-sm text-muted">Free forever. No installation required.</p>
        </div>
      </section>
      <SharingPanel />
    </div>
  );
}
