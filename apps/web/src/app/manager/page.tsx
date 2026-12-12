import Link from "next/link";
import { Plus } from "lucide-react";
import { pageOffset } from "@/components/pagination";
import {
  MANAGER_PAGE_SIZE,
  ManagerBookings,
} from "@/features/manager/bookings";
import { CreateCompanyForm } from "@/features/manager/forms";
import { GarageCard } from "@/features/manager/garages";
import styles from "@/features/manager/workbench.module.css";
import { parking } from "@/lib/parking/adapter";
import { requireActor } from "@/lib/parking/session";

export default async function ManagerPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const actor = await requireActor("manager");
  const company = await parking.getCompany(actor);
  if (!company) {
    return (
      <div className={`wrap ${styles.stack}`}>
        <header className="page-heading">
          <p className="eyebrow">Manager</p>
          <h1>Set up your company</h1>
          <p className="muted">
            Create a company to manage garages and customer bookings.
          </p>
        </header>
        <section
          className={`card ${styles.formCard}`}
          aria-label="Company setup"
        >
          <CreateCompanyForm />
        </section>
      </div>
    );
  }

  const skip = pageOffset((await searchParams).page, MANAGER_PAGE_SIZE);
  const [garages, bookings] = await Promise.all([
    parking.listCompanyGarages(actor),
    parking.listCompanyBookings(actor, undefined, skip, MANAGER_PAGE_SIZE),
  ]);
  return (
    <div className={`wrap ${styles.stack}`}>
      <header className={`page-heading ${styles.heading}`}>
        <div>
          <p className="eyebrow">Manager</p>
          <h1>{company.name}</h1>
          <p className="muted">
            Manage parking inventory and vehicle handoffs across your garages.
          </p>
        </div>
        <Link className="button" href="/manager/garages/new">
          <Plus size={17} aria-hidden="true" /> New garage
        </Link>
      </header>
      <div className={styles.stats}>
        <div className={`card ${styles.stat}`}>
          <span className="muted">Garages</span>
          <strong>{garages.length}</strong>
        </div>
        <div className={`card ${styles.stat}`}>
          <span className="muted">Total slots</span>
          <strong>
            {garages.reduce((total, garage) => total + garage.slots.length, 0)}
          </strong>
        </div>
        <div className={`card ${styles.stat}`}>
          <span className="muted">Awaiting review</span>
          <strong>{garages.filter((garage) => !garage.verified).length}</strong>
        </div>
      </div>
      <section
        className={styles.stack}
        aria-labelledby="company-garages-heading"
      >
        <h2 id="company-garages-heading">Garages</h2>
        {garages.length ? (
          <div className={styles.garageGrid}>
            {garages.map((garage) => (
              <GarageCard key={garage.id} garage={garage} />
            ))}
          </div>
        ) : (
          <div className={`card ${styles.empty}`}>
            <strong>No garages yet</strong>
            <p>Create a garage and add its first parking slots.</p>
          </div>
        )}
      </section>
      <ManagerBookings bookings={bookings} skip={skip} basePath="/manager" />
    </div>
  );
}
