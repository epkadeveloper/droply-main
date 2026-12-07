import Link from "next/link";
import { Article } from "@/components/layout/Article";
import { button } from "@/components/ui/button";
import { pageMetadata } from "@/lib/utils/metadata";

export const metadata = pageMetadata("/how-it-works", "How it works", "How to send and receive files with DROPly, how the QR code connects devices, and what your network needs.");

export default function HowItWorksPage() {
  return (
    <>
      <Article
        title="How it works"
        intro="Open, connect, share, done. Both devices only need a modern browser."
        sections={[
          ["Sending", <ol key="s" className="list-decimal space-y-1 pl-5">
            <li>Choose “Send files” and select one or more files.</li>
            <li>Press “Create share”. You get a QR code, a link and a room code.</li>
            <li>When a device asks to join, check its description and press Accept.</li>
            <li>Keep the page open until both sides show that the transfer is complete.</li>
          </ol>],
          ["Receiving", <ol key="r" className="list-decimal space-y-1 pl-5">
            <li>Scan the QR code, open the link, or enter the room code.</li>
            <li>Wait for the sender to approve you. Then you see the file names and sizes.</li>
            <li>Accept, and where your browser allows it, choose where to save.</li>
            <li>Press Save for any file held by the browser. Nothing opens automatically.</li>
          </ol>],
          ["QR connection", <p key="q">The QR code contains a temporary sharing link and nothing else. It only gets a device to the request step: the sender still has to approve it, and each share serves one receiver.</p>],
          ["Direct transfer", <>
            <p>A small connection service introduces the two browsers. Files then travel over an encrypted WebRTC data channel, directly between the devices whenever the networks allow it.</p>
            <p>If they don’t, and a relay (TURN) server is configured, encrypted data passes through that relay. The transfer screen tells you whether you are connected directly or through a relay.</p>
            <p>Both screens show the same security code. Compare it if you want extra assurance that you are connected to each other.</p>
          </>],
          ["Network requirements", <>
            <p>Both devices need internet access to find each other, even on the same Wi-Fi. DROPly does not work offline.</p>
            <p>Devices on the same network, on different Wi-Fi or in different cities can usually connect. Corporate, school, hotel and some mobile networks can block direct connections.</p>
          </>],
          ["Large files and interruptions", <>
            <p>Files are sent in small pieces, so the sender never loads a whole file into memory. How large a file you can receive depends on the receiving device: desktop Chrome and Edge can write straight to disk, while other browsers need temporary storage first.</p>
            <p>If the connection drops, DROPly tries to reconnect and continues from the last stored piece. This works only while both pages stay open. Reloading or closing either page means starting again.</p>
            <p>Phones may pause a browser in the background, so keep DROPly in the foreground during a transfer.</p>
          </>],
        ]}
      />
      <p className="mt-8 text-center">
        <Link href="/#share" className={button()}>Start sharing</Link>
      </p>
    </>
  );
}
