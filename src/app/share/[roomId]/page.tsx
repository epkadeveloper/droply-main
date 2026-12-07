import type { Metadata } from "next";
import { ShareScreen } from "@/components/receiver/ShareScreen";

export const metadata: Metadata = {
  title: "Transfer room",
  description: "A temporary, private DROPly transfer.",
  robots: { index: false, follow: false, nocache: true },
};

export default async function SharePage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  return (
    <div className="mx-auto max-w-lg pt-2">
      <ShareScreen segment={roomId} />
    </div>
  );
}
