"use client";

import { Download, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { JoinForm } from "@/components/receiver/JoinForm";
import { Card } from "@/components/ui/Card";
import { FileDropzone } from "@/components/upload/FileDropzone";
import { useSelection } from "@/stores/selection";

function Heading({ icon: Icon, title, text }: { icon: typeof Upload; title: string; text: string }) {
  return (
    <div className="flex items-center gap-4">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent">
        <Icon aria-hidden className="size-6" />
      </span>
      <div>
        <h2 className="text-lg font-bold">{title}</h2>
        <p className="text-sm text-muted">{text}</p>
      </div>
    </div>
  );
}

export function SharingPanel() {
  const router = useRouter();
  const add = useSelection((state) => state.add);
  const count = useSelection((state) => state.files.length);

  return (
    <div id="share" className="grid scroll-mt-24 gap-4 text-left md:grid-cols-2">
      <Card className="flex flex-col gap-5 focus-within:border-accent">
        <Heading icon={Upload} title="Send files" text="Send files to another device." />
        <FileDropzone
          onFiles={(files) => {
            add(files);
            router.push("/send");
          }}
        >
          {count > 0 && (
            <button type="button" className="text-sm font-semibold text-accent underline" onClick={() => router.push("/send")}>
              Continue with {count} selected {count === 1 ? "file" : "files"}
            </button>
          )}
        </FileDropzone>
      </Card>
      <Card className="flex flex-col gap-5 focus-within:border-accent">
        <Heading icon={Download} title="Receive files" text="Receive files from another device." />
        <div className="flex flex-1 flex-col justify-center gap-4 rounded-2xl bg-subtle p-4">
          <p className="text-sm text-muted">Scan the sender’s QR code, open their sharing link, or join below.</p>
          <JoinForm />
        </div>
      </Card>
    </div>
  );
}
