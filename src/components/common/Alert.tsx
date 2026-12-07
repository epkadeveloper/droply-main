import { Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

export function Alert({ title, children, tone = "error" }: { title?: string; children: ReactNode; tone?: "error" | "info" }) {
  const Icon = tone === "error" ? TriangleAlert : Info;
  return (
    <div
      role={tone === "error" ? "alert" : "note"}
      className={`flex gap-3 rounded-2xl border p-4 text-left text-sm ${
        tone === "error" ? "border-danger/30 bg-danger-soft" : "border-line bg-subtle"
      }`}
    >
      <Icon aria-hidden className={`mt-0.5 size-5 shrink-0 ${tone === "error" ? "text-danger" : "text-accent"}`} />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        <div className="text-muted">{children}</div>
      </div>
    </div>
  );
}
