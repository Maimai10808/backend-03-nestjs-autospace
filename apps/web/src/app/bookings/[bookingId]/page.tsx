import { VEHICLE_LABELS } from "@autospace/types";
import { KeyRound } from "lucide-react";
import { notFound } from "next/navigation";
import {
  BackLink,
  BookingStatusLabel,
  BookingTimeline,
  BookingWindow,
  QuoteSummary,
} from "@/features/customer/presentation";
import { parking } from "@/lib/parking/adapter";
import { ParkingError } from "@/lib/parking/errors";
import { requireActor } from "@/lib/parking/session";

export default async function BookingDetailPage({
  params,
}: {
  params: Promise<{ bookingId: string }>;
}) {
  const { bookingId } = await params;
  const actor = await requireActor("customer", "/bookings/" + bookingId);
  const booking = await parking
    .getBooking(actor, bookingId)
    .catch((error: unknown) => {
      if (error instanceof ParkingError && error.code === "NOT_FOUND")
        notFound();
      throw error;
    });

  return (
    <section className="wrap py-7 sm:py-10">
      <BackLink href="/bookings">Back to my bookings</BackLink>
      <header className="page-heading mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold sm:text-4xl">
            {booking.garageName}
          </h1>
          <p className="muted mt-2 text-sm">
            Booking details · {VEHICLE_LABELS[booking.type]} ·{" "}
            {booking.vehiclePlate}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <BookingStatusLabel status={booking.status} />
          <a
            className="button button-secondary button-sm"
            href={"/bookings/" + booking.id}
          >
            Refresh status
          </a>
        </div>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-5">
          <section
            className="card space-y-5 p-5 sm:p-6"
            aria-label="Reservation"
          >
            <h2 className="text-xl font-semibold">Reservation</h2>
            <BookingWindow
              startsAt={booking.startsAt}
              endsAt={booking.endsAt}
            />
            <div className="border-t border-[#e4e8df] pt-4">
              <QuoteSummary quote={booking.quote} />
            </div>
          </section>
          {booking.pickupLocation || booking.dropoffLocation ? (
            <section
              className="card space-y-4 p-5 sm:p-6"
              aria-labelledby="valet-service"
            >
              <h2 id="valet-service" className="text-xl font-semibold">
                Valet service
              </h2>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {booking.pickupLocation ? (
                  <div>
                    <dt className="muted text-xs">Pickup location</dt>
                    <dd className="mt-1 font-semibold">
                      {booking.pickupLocation}
                    </dd>
                  </div>
                ) : null}
                {booking.dropoffLocation ? (
                  <div>
                    <dt className="muted text-xs">Return location</dt>
                    <dd className="mt-1 font-semibold">
                      {booking.dropoffLocation}
                    </dd>
                  </div>
                ) : null}
              </dl>
              {booking.handoffCode ? (
                <div className="rounded-xl bg-[#f0f5e4] p-4">
                  <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
                    <KeyRound size={16} aria-hidden="true" />
                    Handoff code
                  </p>
                  <p
                    className="font-mono text-xl tracking-[0.2em]"
                    aria-label={"Handoff code " + booking.handoffCode}
                  >
                    {booking.handoffCode}
                  </p>
                  <p className="muted mt-2 text-xs">
                    Share this code with the valet at handoff.
                  </p>
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
        <section
          className="card space-y-4 p-5 sm:p-6"
          aria-labelledby="timeline-heading"
        >
          <h2 id="timeline-heading" className="text-xl font-semibold">
            Booking timeline
          </h2>
          <BookingTimeline events={booking.timeline} />
        </section>
      </div>
    </section>
  );
}
