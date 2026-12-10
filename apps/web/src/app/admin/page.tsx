import { GarageReviews } from "@/features/admin/garage-reviews";
import styles from "@/features/admin/review.module.css";
import { parking } from "@/lib/parking/adapter";
import { requireActor } from "@/lib/parking/session";

export default async function AdminPage() {
  const actor = await requireActor("admin");
  const garages = await parking.listAdminGarages(actor);
  return (
    <div className={`wrap ${styles.stack}`}>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Admin</p>
          <h1>Garage review</h1>
          <p className="muted">
            Review garage details and manage the verification badge shown to
            customers.
          </p>
        </div>
      </header>
      <GarageReviews
        id="pending-garages-heading"
        title="Awaiting review"
        garages={garages.filter((garage) => !garage.verified)}
        empty="All garages have been reviewed."
      />
      <GarageReviews
        id="verified-garages-heading"
        title="Verified garages"
        garages={garages.filter((garage) => garage.verified)}
        empty="Verified garages will appear here."
      />
    </div>
  );
}
