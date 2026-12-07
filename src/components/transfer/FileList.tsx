import { X } from "lucide-react";
import type { ReactNode } from "react";
import { fileExtension, formatBytes } from "@/lib/utils/format";

export interface ListedFile {
  id: string;
  name: string;
  size: number;
}

export function FileList({
  files,
  onRemove,
  action,
}: {
  files: ListedFile[];
  onRemove?: (id: string) => void;
  action?: (index: number) => ReactNode;
}) {
  const total = files.reduce((sum, file) => sum + file.size, 0);
  return (
    <div>
      <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-2xl border border-line">
        {files.map((file, index) => (
          <li key={file.id} className="flex items-center gap-3 p-3">
            <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-[10px] font-bold text-accent">
              {fileExtension(file.name)}
            </span>
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-medium" title={file.name}>
                {file.name}
              </span>
              <span className="text-xs text-muted">
                {formatBytes(file.size)} · {fileExtension(file.name)}
              </span>
            </span>
            {action?.(index)}
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(file.id)}
                className="grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-subtle hover:text-danger"
                aria-label={`Remove ${file.name}`}
              >
                <X aria-hidden className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 flex justify-between text-sm text-muted">
        <span>
          {files.length} {files.length === 1 ? "file" : "files"}
        </span>
        <span>
          Total <strong className="text-ink">{formatBytes(total)}</strong>
        </span>
      </p>
    </div>
  );
}
