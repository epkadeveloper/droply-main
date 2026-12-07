"use client";

import { Plus, Upload } from "lucide-react";
import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { button } from "@/components/ui/button";

/** Files from a drop, skipping folders (which browsers expose as unreadable files). */
function droppedFiles(event: DragEvent): File[] {
  const items = [...event.dataTransfer.items];
  if (items.length === 0) return [...event.dataTransfer.files];
  return items.flatMap((item) => {
    if (item.kind !== "file" || item.webkitGetAsEntry?.()?.isDirectory) return [];
    const file = item.getAsFile();
    return file ? [file] : [];
  });
}

export function FileDropzone({
  onFiles,
  compact = false,
  children,
}: {
  onFiles: (files: File[]) => void;
  compact?: boolean;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <div
      data-testid="dropzone"
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const files = droppedFiles(event);
        if (files.length > 0) onFiles(files);
      }}
      className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed text-center transition-colors ${
        over ? "border-accent bg-accent-soft" : "border-line"
      } ${compact ? "p-4" : "px-4 py-8"}`}
    >
      {children}
      <button type="button" className={button(compact ? "secondary" : "primary")} onClick={() => input.current?.click()}>
        {compact ? <Plus aria-hidden className="size-4" /> : <Upload aria-hidden className="size-4" />}
        {compact ? "Add more files" : "Select files"}
      </button>
      {!compact && <p className="text-xs text-muted">or drag and drop them here</p>}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label="Select files to share"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Allows picking the same file again after removing it.
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
    </div>
  );
}
