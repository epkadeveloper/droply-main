const BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";

const VARIANTS = {
  primary: "bg-accent text-accent-contrast shadow-sm hover:bg-accent-strong",
  secondary: "border border-line bg-surface text-ink hover:bg-subtle",
  ghost: "text-muted hover:bg-subtle hover:text-ink",
  danger: "border border-line bg-surface text-danger hover:bg-danger-soft",
} as const;

/** Shared button styling for <button> and <Link>. */
export const button = (variant: keyof typeof VARIANTS = "primary", extra = ""): string =>
  `${BASE} ${VARIANTS[variant]} ${extra}`;
