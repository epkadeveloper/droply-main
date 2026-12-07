import { SearchX } from "lucide-react";
import Link from "next/link";
import { StatusScreen } from "@/components/common/StatusScreen";
import { button } from "@/components/ui/button";
import { Card } from "@/components/ui/Card";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg pt-2">
      <Card>
        <StatusScreen
          icon={SearchX}
          title="Page not found"
          actions={
            <Link href="/" className={button()}>
              Back to DROPly
            </Link>
          }
        >
          The page you’re looking for doesn’t exist or the link is incomplete.
        </StatusScreen>
      </Card>
    </div>
  );
}
