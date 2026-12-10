import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getActor } from "@/lib/parking/session";
import { roleHome } from "@/lib/parking/session-path";

export default async function ForbiddenPage() {
  const actor = await getActor();
  return (
    <div className="wrap">
      <section className="card access-panel">
        <h1>Access denied</h1>
        <p className="muted">This workspace is available to another role.</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href={actor ? roleHome[actor.role] : "/search"}>
              Back to your workspace
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/login">Switch account</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
