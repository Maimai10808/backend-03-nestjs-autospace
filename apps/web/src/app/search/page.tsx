import {
  VEHICLE_LABELS,
  VEHICLE_TYPES,
  type GarageResult,
} from "@autospace/types";
import { ArrowUpRight, BadgeCheck, CarFront, Search } from "lucide-react";
import Link from "next/link";
import {
  CustomerEmpty,
  LocatedAt,
  formatMoney,
} from "@/features/customer/presentation";
import { SearchMap } from "@/features/customer/search-map";
import {
  readSearch,
  searchPath,
  type RouteQuery,
  type SearchValues,
} from "@/features/customer/search-query";
import { parking } from "@/lib/parking/adapter";
import { ParkingError } from "@/lib/parking/errors";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<RouteQuery>;
}) {
  const query = await searchParams;
  let areas: string[] = [];
  let loadError = "";
  try {
    areas = await parking.listGarageAreas();
  } catch (error) {
    if (!(error instanceof ParkingError)) throw error;
    loadError = error.message;
  }
  const { filters, values, error } = readSearch(query);
  const selectedAreas =
    values.zone && !areas.includes(values.zone) && !error
      ? [...areas, values.zone]
      : areas;
  let notice = loadError || error;
  let garages: GarageResult[] = [];
  if (filters && !loadError) {
    try {
      garages = await parking.searchGarages(filters);
    } catch (error) {
      if (!(error instanceof ParkingError)) throw error;
      notice = error.message;
    }
  }

  return (
    <section className="wrap space-y-5 py-7 sm:space-y-7 sm:py-10">
      <header className="overflow-hidden rounded-3xl bg-[#153f32] px-5 py-6 text-white sm:px-8 sm:py-8">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Find parking
        </h1>
        <p className="mt-2 max-w-lg text-sm text-[#e5ecda]">
          Search San Francisco garages by arrival time, area and vehicle.
        </p>
        <SearchForm values={values} areas={selectedAreas} />
      </header>

      {notice ? (
        <p
          role="alert"
          className="rounded-xl border border-[#ebc2b2] bg-[#fff2eb] px-4 py-3 text-sm text-[#8c351e]"
        >
          {notice}
        </p>
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-2 lg:gap-6">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Available garages</h2>
            {!notice ? (
              <span className="muted text-sm">
                {garages.length} {garages.length === 1 ? "result" : "results"}
              </span>
            ) : null}
          </div>
          {!notice && garages.length === 0 ? (
            <CustomerEmpty
              title="No available garages"
              description="Try another time, vehicle type or area."
              href="/search"
              action="Reset filters"
            />
          ) : null}
          {garages.map((garage) => (
            <GarageCard key={garage.id} garage={garage} values={values} />
          ))}
        </div>
        <div className="lg:sticky lg:top-6">
          <SearchMap
            key={searchPath("/search", values)}
            garages={garages}
            filters={values}
          />
        </div>
      </div>
    </section>
  );
}

function SearchForm({
  values,
  areas,
}: {
  values: SearchValues;
  areas: string[];
}) {
  const controls =
    "w-full min-w-0 rounded-lg border border-white/20 bg-white px-2.5 py-2 text-sm text-[#18291f] [color-scheme:light]";
  return (
    <form
      action="/search"
      method="get"
      className="mt-5 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1.35fr_1.35fr_1fr_1fr_1fr_auto]"
    >
      <label className="grid gap-1 text-xs font-medium text-white">
        Arrival (PT)
        <input
          className={controls}
          type="datetime-local"
          name="startsAt"
          defaultValue={values.startsAt}
          required
        />
      </label>
      <label className="grid gap-1 text-xs font-medium text-white">
        Departure (PT)
        <input
          className={controls}
          type="datetime-local"
          name="endsAt"
          defaultValue={values.endsAt}
          required
        />
      </label>
      <label className="grid gap-1 text-xs font-medium text-white">
        <span id="search-area-label">Area</span>
        <select
          className={controls}
          name="zone"
          defaultValue={values.zone}
          aria-labelledby="search-area-label"
        >
          <option value="">All areas</option>
          {areas.map((zone) => (
            <option key={zone}>{zone}</option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-xs font-medium text-white">
        <span id="search-vehicle-type-label">Vehicle type</span>
        <select
          className={controls}
          name="type"
          defaultValue={values.type}
          aria-labelledby="search-vehicle-type-label"
        >
          <option value="">Any type</option>
          {VEHICLE_TYPES.map((type) => (
            <option key={type} value={type}>
              {VEHICLE_LABELS[type]}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-xs font-medium text-white">
        Max hourly rate
        <input
          className={controls}
          type="number"
          name="maxRate"
          placeholder="Any price"
          min="0"
          max="99999"
          step="0.01"
          defaultValue={values.maxRate}
        />
      </label>
      <button
        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#d9ef8b] px-4 text-sm font-bold text-[#153f32] outline-offset-4 hover:bg-[#e7f5b8]"
        type="submit"
      >
        <Search size={17} aria-hidden="true" />
        Search
      </button>
    </form>
  );
}

function GarageCard({
  garage,
  values,
}: {
  garage: GarageResult;
  values: SearchValues;
}) {
  const minRate = Math.min(
    ...garage.availability.map((option) => option.hourlyRateCents),
  );
  const spaceCount = garage.availability.reduce(
    (sum, option) => sum + option.count,
    0,
  );
  return (
    <article className="card space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#edf3dc] text-[#153f32]">
            <CarFront size={22} aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-lg font-semibold">{garage.name}</h3>
            <p className="muted mt-1 text-sm">
              <LocatedAt address={garage.address} />
            </p>
          </div>
        </div>
        <div>
          <p className="text-lg font-semibold">
            {formatMoney(minRate)}
            <span className="muted text-xs font-normal"> / hr</span>
          </p>
          <p className="muted text-xs">{garage.zone}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e5e8df] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="chip">
            {spaceCount} {spaceCount === 1 ? "space" : "spaces"} available
          </span>
          {garage.verified ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#38664f]">
              <BadgeCheck size={15} aria-hidden="true" />
              Verified
            </span>
          ) : (
            <span className="muted text-xs">Not verified</span>
          )}
        </div>
        <Link
          href={searchPath("/garages/" + garage.id, values)}
          className="inline-flex items-center gap-1 text-sm font-semibold text-[#153f32] underline-offset-4 hover:underline"
          aria-label={"View garage " + garage.name}
        >
          View garage
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
