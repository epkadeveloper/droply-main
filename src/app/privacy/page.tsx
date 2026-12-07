import { Article } from "@/components/layout/Article";
import { pageMetadata } from "@/lib/utils/metadata";

export const metadata = pageMetadata("/privacy", "Privacy Policy", "What DROPly exchanges, what it keeps temporarily, how relays work and how rooms are cleaned up.");

export default function PrivacyPage() {
  return (
    <Article
      title="Privacy Policy"
      intro="DROPly has no accounts and does not store your files. Here is exactly what happens. Last updated 26 November 2026."
      sections={[
        ["No permanent file storage", <p key="a">File contents and file names are not uploaded to the DROPly web app or connection service, and neither stores them. They are sent over the WebRTC data channel to the receiver you approve.</p>],
        ["Direct transfer whenever possible", <p key="b">Browsers try to connect directly. WebRTC encrypts the data in transit. A direct connection means the two devices can learn each other’s IP addresses.</p>],
        ["Temporary signaling", <>
          <p>To pair devices, the connection service temporarily holds in memory: a random room ID and code, hashed access tokens, a short browser and operating system label, expiry times, and open connections. It forwards connection setup messages, which contain network addresses, without storing them.</p>
          <p>IP addresses are used in memory for rate limiting. The application keeps no database. The companies hosting a DROPly deployment may keep their own access logs.</p>
          <p>A public STUN server (Google’s by default; the operator can change it) helps a browser discover its public address and therefore sees your IP address.</p>
        </>],
        ["Relay (TURN) servers", <p key="c">When a direct connection fails and a relay is configured, the encrypted file data passes through that relay. The relay cannot read the contents, but it sees IP addresses, timing and the amount of data.</p>],
        ["Room expiration", <p key="d">A share that nobody has joined expires after a short time (10 minutes by default). Rooms are deleted when a transfer ends, when someone leaves, shortly after a participant disappears, and when the service restarts.</p>],
        ["Data on your device", <p key="e">Browsers without direct disk saving keep received data in site storage until you leave the transfer page. If a tab is closed abruptly, leftovers older than a day are removed the next time you receive files. Your theme choice is stored in your browser. DROPly sets no cookies and includes no analytics or advertising.</p>],
        ["Browser compatibility", <p key="f">DROPly targets current Chrome, Edge, Firefox and Safari. Saving options and the largest practical file size differ between browsers and devices, especially on iPhone and iPad.</p>],
        ["Limits of this protection", <p key="g">No system removes all privacy risk. Anyone with your link can request to join until you accept someone, so approve only devices you recognise. The security of connection setup depends on the service operator; comparing the security code on both screens helps detect interference.</p>],
        ["Your responsibility", <p key="h">You are responsible for the files you share and for having the right to share them. Only open received files from people you trust. DROPly does not scan files for malware.</p>],
      ]}
    />
  );
}
