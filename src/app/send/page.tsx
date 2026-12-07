import { SendScreen } from "@/components/upload/SendScreen";
import { pageMetadata } from "@/lib/utils/metadata";

export const metadata = pageMetadata("/send", "Send files", "Choose files and share them with another device using a QR code, link or room code.");

export default function SendPage() {
  return (
    <div className="mx-auto max-w-lg pt-2">
      <SendScreen />
    </div>
  );
}
