import { SITE } from "@/config/site";

export function Footer() {
  return (
    <footer className="mx-auto w-full max-w-5xl px-4 py-8 text-center text-xs text-muted">
      <p>
        {SITE.name} · {SITE.tagline}
      </p>
      <p className="mt-1">Created by {SITE.creator}</p>
    </footer>
  );
}
