import { Download } from "lucide-react";
import { JoinForm } from "@/components/receiver/JoinForm";
import { Card } from "@/components/ui/Card";
import { pageMetadata } from "@/lib/utils/metadata";

export const metadata = pageMetadata("/receive", "Receive files", "Join a DROPly share with a room code or sharing link and receive files on this device.");

export default function ReceivePage() {
  return (
    <div className="mx-auto max-w-lg pt-2">
      <Card className="flex flex-col items-center gap-5 text-center">
        <span className="grid size-16 place-items-center rounded-2xl bg-accent-soft text-accent">
          <Download aria-hidden className="size-8" />
        </span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Receive files</h1>
          <p className="text-muted">Scan the sender’s QR code with your camera, or join here.</p>
        </div>
        <JoinForm />
      </Card>
    </div>
  );
}
