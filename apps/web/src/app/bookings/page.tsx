import { VEHICLE_LABELS, type Booking } from "@autospace/types";
import { ArrowUpRight, CircleParking, Plus } from "lucide-react";
import Link from "next/link";
import {
  BookingStatusLabel,
  BookingWindow,
  CustomerEmpty,
  formatMoney,
} from "@/features/customer/presentation";
import { parking } from "@/lib/parking/adapter";
import { requireActor } from "@/lib/parking/session";

export default async function BookingsPage() {
  const actor = await requireActor("customer", "/bookings");
  const bookings = await parking.listMyBookings(actor);

  return (
    <section className="wrap space-y-5 py-7 sm:space-y-7 sm:py-10">
      <header className="page-heading flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold sm:text-4xl">My bookings</h1>
          <p className="muted mt-2 text-sm">
            View your reservations and parking history.
          </p>
        </div>
        {bookings.length > 0 ? (
          <Link href="/search" className="button">
            <Plus size={17} aria-hidden="true" />
            Find parking
          </Link>
        ) : null}
      </header>
      {bookings.length ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {bookings.map((booking) => (
            <li key={booking.id}>
              <BookingCard booking={booking} />
            </li>
          ))}
        </ul>
      ) : (
        <CustomerEmpty
          title="No bookings yet"
          description="Your reservations will appear here after you complete the demo checkout."
          href="/search"
          action="Find parking"
        />
      )}
    </section>
  );
}

function BookingCard({ booking }: { booking: Booking }) {
  return (
    <article className="card h-full space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-lg bg-[#eaf2d8] text-[#153f32]">
            <CircleParking size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold">{booking.garageName}</h2>
            <p className="muted text-xs">
              {VEHICLE_LABELS[booking.type]} · {booking.vehiclePlate}
            </p>
          </div>
        </div>
        <BookingStatusLabel status={booking.status} />
      </div>
      <BookingWindow startsAt={booking.startsAt} endsAt={booking.endsAt} />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e4e8df] pt-3">
        <span className="text-sm font-semibold">
          {formatMoney(booking.quote.totalCents)}
        </span>
        <Link
          href={"/bookings/" + booking.id}
          className="inline-flex items-center gap-1 text-sm font-semibold text-[#153f32] underline-offset-4 hover:underline"
          aria-label={
            "View booking for " +
            booking.garageName +
            ", " +
            booking.vehiclePlate
          }
        >
          View booking
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
