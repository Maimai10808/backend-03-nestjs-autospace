import Link from "next/link";
import { notFound } from "next/navigation";
import { VerificationForm } from "@/features/admin/verify-form";
import { Inventory } from "@/features/manager/garages";
import { parking } from "@/lib/parking/adapter";
import { ParkingError } from "@/lib/parking/errors";
import { requireActor } from "@/lib/parking/session";

const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Los_Angeles",
});

export default async function AdminGaragePage({
  params,
}: {
  params: Promise<{ garageId: string }>;
}) {
  const actor = await requireActor("admin");
  if (!parking.getAdminGarage) notFound();
  const { garageId } = await params;
  const garage = await parking
    .getAdminGarage(actor, garageId)
    .catch((error) => {
      if (
        error instanceof ParkingError &&
        (error.code === "NOT_FOUND" || error.code === "VALIDATION")
      )
        notFound();
      throw error;
    });
  return (
    <div className="wrap grid gap-5">
      <Link href="/admin" className="w-fit underline underline-offset-4">
        Back to garage review
      </Link>
      <header className="page-heading">
        <p className="eyebrow">Admin · Garage review</p>
        <h1>{garage.name}</h1>
        <p className="muted">
          {garage.address} · {garage.zone}
        </p>
        {garage.description && <p>{garage.description}</p>}
      </header>
      <section
        aria-label="Garage verification"
        className="card flex flex-wrap items-center justify-between gap-4 p-5"
      >
        <div className="grid gap-3">
          <h2>{garage.verified ? "Verified" : "Awaiting review"}</h2>
          <Inventory garage={garage} />
        </div>
        <VerificationForm
          key={String(garage.verified)}
          garageId={garage.id}
          verified={garage.verified}
        />
      </section>
      <section aria-labelledby="review-history" className="card grid gap-3 p-5">
        <h2 id="review-history">Review history</h2>
        {garage.reviews.length > 0 ? (
          <>
            <p className="muted text-sm">
              Latest 20 decisions · San Francisco local time
            </p>
            <ol className="divide-y divide-border">
              {garage.reviews.map((review, index) => (
                <li
                  key={`${review.reviewedAt}-${index}`}
                  className="flex flex-wrap justify-between gap-3 py-3"
                >
                  <span>
                    <strong>{review.adminName}</strong>{" "}
                    {review.verified
                      ? "verified this garage"
                      : "removed verification"}
                  </span>
                  <time className="muted" dateTime={review.reviewedAt}>
                    {dateTime.format(new Date(review.reviewedAt))}
                  </time>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p className="muted">No review decisions yet.</p>
        )}
      </section>
    </div>
  );
}
