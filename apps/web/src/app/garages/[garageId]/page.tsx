import { VEHICLE_LABELS, VEHICLE_TYPES } from "@autospace/types";
import { BadgeCheck, CarFront, CircleParking, LogIn } from "lucide-react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { BookingForm } from "@/features/customer/booking-form";
import {
  BackLink,
  LocatedAt,
  formatMoney,
} from "@/features/customer/presentation";
import {
  readSearch,
  searchPath,
  type RouteQuery,
} from "@/features/customer/search-query";
import { parking } from "@/lib/parking/adapter";
import { ParkingError } from "@/lib/parking/errors";
import { getActor } from "@/lib/parking/session";

type GaragePageProps = {
  params: Promise<{ garageId: string }>;
  searchParams: Promise<RouteQuery>;
};

export default async function GaragePage({
  params,
  searchParams,
}: GaragePageProps) {
  const [{ garageId }, query, actor] = await Promise.all([
    params,
    searchParams,
    getActor(),
  ]);
  const { values, filters, error } = readSearch(query);
  const garage = await parking.getGarage(garageId).catch((error: unknown) => {
    if (error instanceof ParkingError && error.code === "NOT_FOUND") notFound();
    throw error;
  });
  const matches = filters
    ? await parking.searchGarages({
        startsAt: filters.startsAt,
        endsAt: filters.endsAt,
        zone: garage.zone,
      })
    : [];
  const availability =
    matches.find((item) => item.id === garage.id)?.availability ?? [];
  const types = VEHICLE_TYPES.filter((type) =>
    garage.slots.some((slot) => slot.type === type),
  );
  const login =
    "/login?" +
    new URLSearchParams({
      returnTo: searchPath("/garages/" + garage.id, values),
    });

  return (
    <section className="wrap py-7 sm:py-10">
      <BackLink href={searchPath("/search", values)}>Back to search</BackLink>
      <div className="grid items-start gap-5 lg:grid-cols-[1.15fr_0.85fr] lg:gap-6">
        <div className="space-y-5">
          <header className="overflow-hidden rounded-3xl bg-[#153f32] p-6 text-white sm:p-9">
            <div className="mb-7 inline-grid size-12 place-items-center rounded-xl bg-[#d9ef8b] text-[#153f32]">
              <CircleParking size={26} aria-hidden="true" />
            </div>
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <span className="rounded-full bg-white/12 px-2.5 py-1">
                {garage.zone}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white/12 px-2.5 py-1">
                {garage.verified ? (
                  <>
                    <BadgeCheck size={14} aria-hidden="true" />
                    Verified
                  </>
                ) : (
                  "Not verified"
                )}
              </span>
            </div>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
              {garage.name}
            </h1>
            <p className="mt-3 text-sm text-[#e1ebdd]">
              <LocatedAt address={garage.address} />
            </p>
            <p className="mt-5 max-w-lg text-sm leading-6 text-[#e1ebdd]">
              {garage.description}
            </p>
          </header>

          <section
            className="card space-y-4 p-5 sm:p-6"
            aria-labelledby="availability-heading"
          >
            <div>
              <h2 id="availability-heading" className="text-xl font-semibold">
                Availability
              </h2>
              <p className="muted mt-1 text-sm">
                {values.startsAt.replace("T", " ")} to{" "}
                {values.endsAt.replace("T", " ")} PT
              </p>
            </div>
            {error ? (
              <p role="alert" className="text-sm text-[#8c351e]">
                {error}
              </p>
            ) : null}
            {!error && availability.length === 0 ? (
              <p className="muted text-sm">
                No spaces are available in this window. Try another arrival or
                departure time.
              </p>
            ) : null}
            <ul className="divide-y divide-[#e4e8df]">
              {availability.map((option) => (
                <li
                  key={option.type}
                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center gap-2">
                    <CarFront size={18} aria-hidden="true" />
                    <span className="text-sm font-semibold">
                      {VEHICLE_LABELS[option.type]}
                    </span>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold">
                      {formatMoney(option.hourlyRateCents)} / hr
                    </p>
                    <p className="muted text-xs">
                      {option.count} {option.count === 1 ? "space" : "spaces"}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section
          className="card space-y-4 p-5 sm:p-6"
          aria-labelledby="booking-heading"
        >
          <div>
            <h2 id="booking-heading" className="text-xl font-semibold">
              Reserve a space
            </h2>
            <p className="muted mt-1 text-sm">
              Choose your time and vehicle to review a quote.
            </p>
          </div>
          {!types.length ? (
            <p className="muted text-sm">
              This garage has no reservable spaces yet.
            </p>
          ) : actor?.role === "customer" ? (
            <BookingForm
              garageId={garage.id}
              startsAt={values.startsAt}
              endsAt={values.endsAt}
              options={types}
              preferredVehicle={filters?.type}
            />
          ) : (
            <Link href={login} className="button block w-full justify-center">
              <LogIn size={17} aria-hidden="true" />
              {actor ? "Switch to a customer account" : "Sign in to reserve"}
            </Link>
          )}
        </section>
      </div>
    </section>
  );
}
