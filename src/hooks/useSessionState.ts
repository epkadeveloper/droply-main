"use client";

import { useSyncExternalStore } from "react";
import type { ObservableState } from "@/lib/utils/store";

const never = () => () => undefined;
const nothing = () => null;

export function useSessionState<T extends object>(session: ObservableState<T> | null): T | null {
  return useSyncExternalStore<T | null>(
    session?.subscribe ?? never,
    session?.getSnapshot ?? nothing,
    nothing,
  );
}
