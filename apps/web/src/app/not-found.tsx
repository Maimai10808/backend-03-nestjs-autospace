import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="wrap">
      <section className="card access-panel">
        <h1>Not found</h1>
        <p className="muted">This page or record is unavailable.</p>
        <Button asChild className="w-fit">
          <Link href="/search">Find parking</Link>
        </Button>
      </section>
    </div>
  );
}
