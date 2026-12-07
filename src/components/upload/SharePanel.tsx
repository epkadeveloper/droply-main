"use client";

import { Check, Copy, Download, LoaderCircle, Share2 } from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";
import { useRef, useState } from "react";
import { button } from "@/components/ui/button";
import { useClientValue } from "@/hooks/useClientValue";
import type { ShareRoom } from "@/lib/session/sender";
import { copyText, downloadBlob } from "@/lib/utils/browser";
import { formatRoomCode } from "../../../shared/protocol";

export function SharePanel({ room }: { room: ShareRoom }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = useState<"link" | "code" | "failed" | null>(null);
  const canShare = useClientValue(() => typeof navigator.share === "function", false);
  const code = formatRoomCode(room.code);

  const copy = async (what: "link" | "code", text: string) => {
    setCopied((await copyText(text)) ? what : "failed");
    setTimeout(() => setCopied(null), 2500);
  };

  const share = () =>
    navigator.share({ title: "DROPly", text: "Receive my files on DROPly", url: room.url }).catch((error: unknown) => {
      // Dismissing the share sheet is not an error.
      if (!(error instanceof DOMException && error.name === "AbortError")) void copy("link", room.url);
    });

  return (
    <div className="flex flex-col items-center gap-5 text-center">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Scan to receive</h1>
        <p className="text-muted">Open the camera on the other device, or share the link.</p>
      </div>
      <div className="w-full max-w-60 rounded-2xl border border-line bg-white p-2">
        <QRCodeCanvas
          ref={canvas}
          value={room.url}
          size={720}
          level="M"
          marginSize={3}
          style={{ width: "100%", height: "auto" }}
          role="img"
          aria-label="QR code containing the sharing link"
        />
      </div>
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-muted">Room code</p>
        <button
          type="button"
          className="rounded-xl px-3 py-1 font-mono text-3xl font-bold tracking-widest hover:bg-subtle"
          onClick={() => copy("code", code)}
          aria-label={`Copy room code ${code}`}
          data-testid="room-code"
        >
          {code}
        </button>
      </div>
      <div className="flex w-full items-center gap-2 rounded-xl border border-line bg-subtle p-1.5 pl-3">
        <input
          readOnly
          value={room.url}
          aria-label="Sharing link"
          className="min-w-0 flex-1 bg-transparent text-sm text-muted"
          onFocus={(event) => event.target.select()}
        />
        <button type="button" className={button("primary", "shrink-0")} onClick={() => copy("link", room.url)}>
          {copied === "link" ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
          {copied === "link" ? "Copied" : "Copy link"}
        </button>
      </div>
      <p className="sr-only" role="status">
        {copied === "link" ? "Link copied" : copied === "code" ? "Code copied" : ""}
      </p>
      {copied === "failed" && <p role="alert" className="text-sm text-danger">Couldn’t copy. Select the link and copy it manually.</p>}
      {copied === "code" && <p aria-hidden className="text-sm text-success">Code copied</p>}
      <div className="flex w-full flex-wrap justify-center gap-3">
        {canShare && (
          <button type="button" className={button("secondary")} onClick={share}>
            <Share2 aria-hidden className="size-4" /> Share
          </button>
        )}
        <button
          type="button"
          className={button("secondary")}
          onClick={() => canvas.current?.toBlob((blob) => blob && downloadBlob(blob, `droply-${room.code}.png`))}
        >
          <Download aria-hidden className="size-4" /> Download QR
        </button>
      </div>
      <p className="flex items-center gap-2 text-sm text-muted" role="status">
        <LoaderCircle aria-hidden className="size-4 animate-spin text-accent" />
        Waiting for a receiver · expires at{" "}
        {new Date(room.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
      </p>
    </div>
  );
}
