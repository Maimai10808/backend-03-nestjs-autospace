import type { Garage } from "@autospace/types";
import { BadgeCheck, MapPin, ShieldCheck } from "lucide-react";
import { VerificationForm } from "./verify-form";
import styles from "./review.module.css";

function GarageReview({ garage }: { garage: Garage }) {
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
        <p className={styles.address}>
          <MapPin size={15} aria-hidden="true" />
          {garage.address}
        </p>
        <p className="muted">
          {garage.zone} · {garage.slots.length} parking{" "}
          {garage.slots.length === 1 ? "space" : "spaces"}
        </p>
        {garage.description && <p>{garage.description}</p>}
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
  garages: Garage[];
  empty: string;
}) {
  return (
    <section className={styles.stack} aria-labelledby={id}>
      <header className={styles.sectionHeading}>
        <h2 id={id}>{title}</h2>
        <span className="chip">{garages.length}</span>
      </header>
      {garages.length ? (
        <div className={styles.reviewList}>
          {garages.map((garage) => (
            <GarageReview key={garage.id} garage={garage} />
          ))}
        </div>
      ) : (
        <p className={`card ${styles.empty}`}>{empty}</p>
      )}
    </section>
  );
}
