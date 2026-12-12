import Link from "next/link";
import { parking, type AdminGarage, type Page } from "@/lib/parking/adapter";
import { BadgeCheck, MapPin, ShieldCheck } from "lucide-react";
import { VerificationForm } from "./verify-form";
import styles from "./review.module.css";

function GarageReview({ garage }: { garage: AdminGarage }) {
  const Icon = garage.verified ? BadgeCheck : ShieldCheck;
  return (
    <article className={`card ${styles.garage}`}>
      <div className={styles.mark}>
        <Icon size={22} aria-hidden="true" />
      </div>
      <div className={styles.garageDetails}>
        <div className={styles.garageHeading}>
          <h3>{garage.name}</h3>
          <span className="chip">
            {garage.verified ? "Verified" : "Awaiting review"}
          </span>
        </div>
        {garage.address && (
          <p className={styles.address}>
            <MapPin size={15} aria-hidden="true" />
            {garage.address}
          </p>
        )}
        <p className="muted">
          {garage.companyName ?? garage.zone} · {garage.slotCount} parking{" "}
          {garage.slotCount === 1 ? "space" : "spaces"}
        </p>
        {garage.description && <p>{garage.description}</p>}
        {parking.getAdminGarage && (
          <Link
            className="text-sm font-semibold underline underline-offset-4"
            href={`/admin/garages/${encodeURIComponent(garage.id)}`}
          >
            Review details
          </Link>
        )}
      </div>
      <VerificationForm
        key={String(garage.verified)}
        garageId={garage.id}
        verified={garage.verified}
      />
    </article>
  );
}

export function GarageReviews({
  id,
  title,
  garages,
  empty,
}: {
  id: string;
  title: string;
  garages: Page<AdminGarage>;
  empty: string;
}) {
  return (
    <section className={styles.stack} aria-labelledby={id}>
      <header className={styles.sectionHeading}>
        <h2 id={id}>{title}</h2>
        <span className="chip">{garages.total}</span>
      </header>
      {garages.items.length ? (
        <div className={styles.reviewList}>
          {garages.items.map((garage) => (
            <GarageReview key={garage.id} garage={garage} />
          ))}
        </div>
      ) : (
        <p className={`card ${styles.empty}`}>
          {garages.total ? "No garages on this page." : empty}
        </p>
      )}
    </section>
  );
}
