import { pageOffset, Pagination } from "@/components/pagination";
import { GarageReviews } from "@/features/admin/garage-reviews";
import styles from "@/features/admin/review.module.css";
import { parking } from "@/lib/parking/adapter";
import { nestMode } from "@/lib/parking/mode";
import { requireActor } from "@/lib/parking/session";

const take = 20;
type Filters = {
  pendingPage?: string | string[];
  verifiedPage?: string | string[];
};

function pageLink(pending: number, verified: number) {
  const query = new URLSearchParams();
  if (pending) query.set("pendingPage", String(pending / take + 1));
  if (verified) query.set("verifiedPage", String(verified / take + 1));
  return query.size ? `/admin?${query}` : "/admin";
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Filters>;
}) {
  const actor = await requireActor("admin");
  const filters = await searchParams;
  const pendingOffset = pageOffset(filters.pendingPage, take);
  const verifiedOffset = pageOffset(filters.verifiedPage, take);
  const [pending, verified] = await Promise.all([
    parking.listAdminGarages(actor, false, pendingOffset, take),
    parking.listAdminGarages(actor, true, verifiedOffset, take),
  ]);
  return (
    <div className={`wrap ${styles.stack}`}>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Admin</p>
          <h1>Garage review</h1>
          <p className="muted">
            {nestMode
              ? "Only verified garages appear in search and accept new bookings. Removing verification keeps existing bookings active."
              : "Review garage details and manage the verification badge shown to customers."}
          </p>
        </div>
      </header>
      <GarageReviews
        id="pending-garages-heading"
        title="Awaiting review"
        garages={pending}
        empty="All garages have been reviewed."
      />
      <Pagination
        label="Pending garage pages"
        skip={pendingOffset}
        total={pending.total}
        take={take}
        href={(offset) =>
          pageLink(offset, verifiedOffset) + "#pending-garages-heading"
        }
      />
      <GarageReviews
        id="verified-garages-heading"
        title="Verified garages"
        garages={verified}
        empty="Verified garages will appear here."
      />
      <Pagination
        label="Verified garage pages"
        skip={verifiedOffset}
        total={verified.total}
        take={take}
        href={(offset) =>
          pageLink(pendingOffset, offset) + "#verified-garages-heading"
        }
      />
    </div>
  );
}
