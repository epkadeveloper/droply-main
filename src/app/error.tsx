"use client";

import { CircleX } from "lucide-react";
import { StatusScreen } from "@/components/common/StatusScreen";
import { button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";
import { appError } from "@/lib/utils/errors";

export default function ErrorPage({ reset }: { reset: () => void }) {
  const error = appError("unknown");
  return (
    <div className="mx-auto max-w-lg pt-2">
      <Card>
        <StatusScreen
          icon={CircleX}
          tone="danger"
          title={error.title}
          actions={
            <button type="button" className={button()} onClick={reset}>
              Try again
            </button>
          }
        >
          {error.message}
        </StatusScreen>
      </Card>
    </div>
  );
}
