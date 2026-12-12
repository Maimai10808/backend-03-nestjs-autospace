import { Pagination } from "@/components/pagination";
import type { ManagerBooking, Page } from "@/lib/parking/adapter";
import type { BookingStatus } from "@autospace/types";
import { VEHICLE_LABELS } from "@autospace/types";
import { VisitControl } from "./forms";
import styles from "./workbench.module.css";

export const MANAGER_PAGE_SIZE = 20;

const statusLabels = {
  BOOKED: "Booked",
  VALET_ASSIGNED_FOR_CHECK_IN: "Pickup assigned",
  VALET_PICKED_UP: "Picked up",
  CHECKED_IN: "Checked in",
  VALET_ASSIGNED_FOR_CHECK_OUT: "Return assigned",
  CHECKED_OUT: "Checked out",
  VALET_RETURNED: "Returned",
} satisfies Record<BookingStatus, string>;

const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Los_Angeles",
});

function pendingVisit(booking: ManagerBooking) {
  if (
    booking.status === "VALET_PICKED_UP" ||
    (booking.status === "BOOKED" && !booking.hasPickup)
  ) {
    return "check-in";
  }
  if (
    booking.status === "VALET_ASSIGNED_FOR_CHECK_OUT" ||
    (booking.status === "CHECKED_IN" && !booking.hasDropoff)
  ) {
    return "check-out";
  }
}

export function ManagerBookings({
  bookings,
  skip,
  basePath,
}: {
  bookings: Page<ManagerBooking>;
  skip: number;
  basePath: string;
}) {
  return (
    <section className={styles.stack} aria-labelledby="garage-bookings-heading">
      <header className={styles.sectionHeading}>
        <div>
          <h2 id="garage-bookings-heading">Garage bookings</h2>
          <p className="muted">All times shown in San Francisco local time.</p>
        </div>
        <span className="chip">
          {bookings.total} {bookings.total === 1 ? "booking" : "bookings"}
        </span>
      </header>
      {bookings.items.length === 0 ? (
        <div className={`card ${styles.empty}`}>
          <strong>
            {bookings.total ? "No bookings on this page" : "No bookings yet"}
          </strong>
          {bookings.total === 0 && (
            <p>Confirmed customer bookings will appear here.</p>
          )}
        </div>
      ) : (
        <div className={`card ${styles.scroll}`}>
          <table className={styles.table} aria-label="Garage bookings">
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Garage</th>
                <th>Reserved time</th>
                <th>Status</th>
                <th>Handoff</th>
              </tr>
            </thead>
            <tbody>
              {bookings.items.map((booking) => {
                const action = pendingVisit(booking);
                return (
                  <tr key={booking.id}>
                    <td>
                      <strong>{booking.vehiclePlate}</strong>
                      <small className="muted">
                        {booking.customerName} · {VEHICLE_LABELS[booking.type]}
                      </small>
                    </td>
                    <td>{booking.garageName}</td>
                    <td>
                      <time dateTime={booking.startsAt}>
                        {dateTime.format(new Date(booking.startsAt))}
                      </time>
                      <small className="muted">
                        Until {dateTime.format(new Date(booking.endsAt))}
                      </small>
                    </td>
                    <td>
                      <span className="chip">
                        {statusLabels[booking.status]}
                      </span>
                      {booking.timeline.length > 0 && (
                        <details className={styles.timeline}>
                          <summary>Timeline</summary>
                          <ol>
                            {booking.timeline.map((event) => (
                              <li key={event.id}>
                                {statusLabels[event.status]} · {event.actorName}{" "}
                                · {dateTime.format(new Date(event.at))}
                              </li>
                            ))}
                          </ol>
                        </details>
                      )}
                    </td>
                    <td>
                      {action ? (
                        <VisitControl
                          key={action}
                          bookingId={booking.id}
                          action={action}
                        />
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        label="Booking pages"
        skip={skip}
        total={bookings.total}
        take={MANAGER_PAGE_SIZE}
        href={(offset) =>
          `${basePath}?page=${offset / MANAGER_PAGE_SIZE + 1}#garage-bookings-heading`
        }
      />
    </section>
  );
}
