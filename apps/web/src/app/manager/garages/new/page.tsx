import Link from "next/link";
import { redirect } from "next/navigation";
import { CreateGarageForm } from "@/features/manager/forms";
import styles from "@/features/manager/workbench.module.css";
import { parking } from "@/lib/parking/adapter";
import { requireActor } from "@/lib/parking/session";

export default async function NewGaragePage() {
  const actor = await requireActor("manager");
  const company = await parking.getCompany(actor);
  if (!company) redirect("/manager");

  return (
    <div className={`wrap ${styles.stack}`}>
      <Link className={styles.back} href="/manager">
        Back to garages
      </Link>
      <header className="page-heading">
        <div>
          <p className="eyebrow">{company.name}</p>
          <h1>New garage</h1>
          <p className="muted">
            Set its location, then group its parking spaces by vehicle type and
            rate.
          </p>
        </div>
      </header>
      <CreateGarageForm />
    </div>
  );
}
