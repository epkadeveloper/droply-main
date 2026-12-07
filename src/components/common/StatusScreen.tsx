import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Centered icon, headline and actions used for waiting and end states. */
export function StatusScreen({
  icon: Icon,
  title,
  children,
  actions,
  tone = "accent",
  busy = false,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  tone?: "accent" | "success" | "danger";
  busy?: boolean;
}) {
  const colors = {
    accent: "bg-accent-soft text-accent",
    success: "bg-success-soft text-success",
    danger: "bg-danger-soft text-danger",
  }[tone];
  return (
    <div className="flex flex-col items-center gap-3 py-2 text-center">
      <span className={`grid size-16 place-items-center rounded-2xl ${colors}`}>
        <Icon aria-hidden className={`size-8 ${busy ? "animate-spin" : ""}`} />
      </span>
      <div role="status">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      </div>
      {children && <div className="max-w-md text-muted">{children}</div>}
      {actions && <div className="mt-3 flex w-full flex-col justify-center gap-3 sm:flex-row">{actions}</div>}
    </div>
  );
}
