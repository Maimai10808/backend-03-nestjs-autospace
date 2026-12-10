import Link from "next/link";
import { notFound } from "next/navigation";
import { ManagerBookings } from "@/features/manager/bookings";
import { AddSlotsForm } from "@/features/manager/forms";
import { Inventory } from "@/features/manager/garages";
import styles from "@/features/manager/workbench.module.css";
import { parking } from "@/lib/parking/adapter";
import { requireActor } from "@/lib/parking/session";

export default async function ManagerGaragePage({
  params,
}: {
  params: Promise<{ garageId: string }>;
}) {
  const [{ garageId }, actor] = await Promise.all([
    params,
    requireActor("manager"),
  ]);
  const garages = await parking.listCompanyGarages(actor);
  const garage = garages.find((item) => item.id === garageId);
  if (!garage) notFound();
  const bookings = await parking.listCompanyBookings(actor, garage.id);

  return (
    <div className={`wrap ${styles.stack}`}>
      <Link className={styles.back} href="/manager">
        Back to garages
      </Link>
      <header className={`page-heading ${styles.heading}`}>
        <div>
          <p className="eyebrow">Garage operations</p>
          <h1>{garage.name}</h1>
          <p className="muted">
            {garage.address} · {garage.zone}
          </p>
        </div>
        <span className="chip">
          {garage.verified ? "Verified" : "Awaiting review"}
        </span>
      </header>
      <section
        className={`card ${styles.formCard}`}
        aria-labelledby="manage-inventory-heading"
      >
        <div className={styles.sectionHeading}>
          <div>
            <h2 id="manage-inventory-heading">Parking inventory</h2>
            <p className="muted">{garage.slots.length} slots configured.</p>
          </div>
          <Inventory garage={garage} />
        </div>
        <AddSlotsForm garageId={garage.id} />
      </section>
      <ManagerBookings bookings={bookings} />
    </div>
  );
}
