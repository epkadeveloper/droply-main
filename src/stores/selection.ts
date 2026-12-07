/** Files chosen on the home page must survive navigation to /send. */
import { create } from "zustand";
import { randomId } from "@/lib/utils/browser";

export interface SelectedFile {
  id: string;
  file: File;
}

interface SelectionStore {
  files: SelectedFile[];
  add(files: Iterable<File>): void;
  remove(id: string): void;
  clear(): void;
}

const key = (file: File): string => `${file.name}\u0000${file.size}\u0000${file.lastModified}`;

export const useSelection = create<SelectionStore>((set) => ({
  files: [],
  add: (incoming) =>
    set((state) => {
      const seen = new Set(state.files.map(({ file }) => key(file)));
      const next = [...state.files];
      for (const file of incoming) {
        if (seen.has(key(file))) continue;
        seen.add(key(file));
        next.push({ id: randomId(9), file });
      }
      return { files: next };
    }),
  remove: (id) => set((state) => ({ files: state.files.filter((item) => item.id !== id) })),
  clear: () => set({ files: [] }),
}));
