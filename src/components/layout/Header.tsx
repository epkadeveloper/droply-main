import Link from "next/link";
import { Logo } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";

const link = "inline-flex min-h-11 items-center rounded-xl px-2 text-sm font-medium text-muted hover:text-ink sm:px-3";

export function Header() {
  return (
    <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-4 py-3">
      <Link href="/" aria-label="DROPly home" className="rounded-xl">
        <Logo />
      </Link>
      <nav aria-label="Main" className="flex items-center">
        <Link href="/how-it-works" className={link}>
          <span className="max-[374px]:hidden">How it works</span>
          <span className="hidden max-[374px]:inline">Guide</span>
        </Link>
        <Link href="/privacy" className={link}>
          Privacy
        </Link>
        <ThemeToggle />
      </nav>
    </header>
  );
}
