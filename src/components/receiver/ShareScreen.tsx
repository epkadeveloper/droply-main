"use client";

import { ClientGate } from "@/components/common/ClientGate";
import { ReceiverRoom } from "./ReceiverRoom";

export function ShareScreen({ segment }: { segment: string }) {
  return <ClientGate>{(config) => <ReceiverRoom key={segment} segment={segment} config={config} />}</ClientGate>;
}
