"use client";

import { useSyncExternalStore } from "react";

const never = () => () => undefined;

/** Reads a browser-only value without causing a hydration mismatch. */
export function useClientValue<T extends string | number | boolean | null>(read: () => T, serverValue: T): T {
  return useSyncExternalStore(never, read, () => serverValue);
}
