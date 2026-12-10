import type { Booking, Quote } from "@autospace/types";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CircleParking,
  MapPin,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { GARAGE_TIMEZONE } from "./search-query";

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const date = new Intl.DateTimeFormat("en-US", {
  timeZone: GARAGE_TIMEZONE,
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatMoney(cents: number) {
  return money.format(cents / 100);
}

export function formatTime(iso: string) {
  return date.format(new Date(iso));
}

const bookingStatus: Record<Booking["status"], string> = {
  BOOKED: "Booked",
  VALET_ASSIGNED_FOR_CHECK_IN: "Pickup assigned",
  VALET_PICKED_UP: "Vehicle picked up",
  CHECKED_IN: "Checked in",
  VALET_ASSIGNED_FOR_CHECK_OUT: "Return assigned",
  CHECKED_OUT: "Checked out",
  VALET_RETURNED: "Vehicle returned",
};

export function BookingStatusLabel({ status }: { status: Booking["status"] }) {
  return <span className="chip">{bookingStatus[status]}</span>;
}

export function BackLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-[#153f32] underline-offset-4 hover:underline focus-visible:underline"
    >
      <ArrowLeft size={17} aria-hidden="true" />
      {children}
    </Link>
  );
}

export function CustomerEmpty({
  title,
  description,
  href,
  action,
}: {
  title: string;
  description: string;
  href?: string;
  action?: string;
}) {
  return (
    <section className="card grid justify-items-center gap-3 p-8 text-center sm:p-12">
      <div className="grid size-12 place-items-center rounded-full bg-[#edf3dc] text-[#153f32]">
        <CircleParking size={23} aria-hidden="true" />
      </div>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="muted max-w-sm text-sm">{description}</p>
      {href && action ? (
        <Link href={href} className="button button-secondary mt-2">
          {action}
        </Link>
      ) : null}
    </section>
  );
}

export function LocatedAt({ address }: { address: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <MapPin size={17} aria-hidden="true" />
      {address}
    </span>
  );
}

export function BookingWindow({
  startsAt,
  endsAt,
}: {
  startsAt: string;
  endsAt: string;
}) {
  return (
    <dl className="grid grid-cols-2 gap-4">
      <div>
        <dt className="muted flex items-center gap-1.5 text-xs">
          <CalendarDays size={13} aria-hidden="true" />
          Arrival (PT)
        </dt>
        <dd className="mt-1 text-sm font-semibold">
          <time dateTime={startsAt}>{formatTime(startsAt)}</time>
        </dd>
      </div>
      <div>
        <dt className="muted flex items-center gap-1.5 text-xs">
          <CalendarDays size={13} aria-hidden="true" />
          Departure (PT)
        </dt>
        <dd className="mt-1 text-sm font-semibold">
          <time dateTime={endsAt}>{formatTime(endsAt)}</time>
        </dd>
      </div>
    </dl>
  );
}

export function QuoteSummary({ quote }: { quote: Quote }) {
  return (
    <dl className="space-y-3 text-sm">
      <div className="flex justify-between gap-3">
        <dt className="muted">Parking</dt>
        <dd>{formatMoney(quote.parkingCents)}</dd>
      </div>
      {quote.pickupCents ? (
        <div className="flex justify-between gap-3">
          <dt className="muted">Valet pickup</dt>
          <dd>{formatMoney(quote.pickupCents)}</dd>
        </div>
      ) : null}
      {quote.dropoffCents ? (
        <div className="flex justify-between gap-3">
          <dt className="muted">Valet return</dt>
          <dd>{formatMoney(quote.dropoffCents)}</dd>
        </div>
      ) : null}
      <div className="flex justify-between gap-3 border-t border-[#e4e8df] pt-3 text-base font-semibold">
        <dt>Total</dt>
        <dd>{formatMoney(quote.totalCents)}</dd>
      </div>
    </dl>
  );
}

export function BookingTimeline({ events }: { events: Booking["timeline"] }) {
  return (
    <ol className="space-y-4">
      {events.map((event) => (
        <li key={event.id} className="flex gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#eaf2d8] text-[#153f32]">
            <Check size={15} aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-semibold">
              {bookingStatus[event.status]}
            </p>
            <p className="muted mt-1 text-xs">
              <time dateTime={event.at}>{formatTime(event.at)} PT</time> ·{" "}
              {event.actorName}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
