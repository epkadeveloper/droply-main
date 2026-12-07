"use client";

import { LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { useClientValue } from "@/hooks/useClientValue";
import { useOnline } from "@/hooks/useOnline";
import { useRuntimeConfig } from "@/hooks/useRuntimeConfig";
import type { RuntimeConfig } from "@/config/runtime";
import { isBrowserSupported } from "@/lib/utils/browser";
import { appError } from "@/lib/utils/errors";
import { Alert } from "./Alert";

/** Renders transfer screens only when the browser and configuration allow it. */
export function ClientGate({ children }: { children: (config: RuntimeConfig) => ReactNode }) {
  const supported = useClientValue(isBrowserSupported, true);
  const online = useOnline();
  const { config, failed, retry } = useRuntimeConfig();

  if (!supported) {
    const error = appError("unsupported_browser");
    return <Alert title={error.title}>{error.message}</Alert>;
  }
  return (
    <div className="space-y-4">
      {!online && <Alert title={appError("network_offline").title}>{appError("network_offline").message}</Alert>}
      {config ? (
        children(config)
      ) : (
        <Card className="flex flex-col items-center gap-3 text-center">
          {failed ? (
            <>
              <Alert title="Couldn't load DROPly">Check your connection and try again.</Alert>
              <button type="button" className={button()} onClick={retry}>
                Try again
              </button>
            </>
          ) : (
            <p role="status" className="flex items-center gap-2 py-6 text-muted">
              <LoaderCircle aria-hidden className="size-5 animate-spin" /> Loading…
            </p>
          )}
        </Card>
      )}
    </div>
  );
}
