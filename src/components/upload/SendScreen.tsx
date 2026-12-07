"use client";

import { ClientGate } from "@/components/common/ClientGate";
import { SendFlow } from "./SendFlow";

export function SendScreen() {
  return <ClientGate>{(config) => <SendFlow config={config} />}</ClientGate>;
}
