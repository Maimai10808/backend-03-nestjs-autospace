import {
  VEHICLE_TYPES,
  type GarageSearch,
  type VehicleType,
} from "@autospace/types";

export const GARAGE_TIMEZONE = "America/Los_Angeles";
export type RouteQuery = Record<string, string | string[] | undefined>;

const localTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: GARAGE_TIMEZONE,
  dateStyle: "short",
  timeStyle: "short",
});
const localShape = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const isoShape =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export function localInputValue(value: Date | string) {
  return localTime.format(new Date(value)).replace(" ", "T");
}

export function timeToIso(value: string) {
  if (isoShape.test(value) && Number.isFinite(Date.parse(value))) {
    const day = value.slice(0, 10);
    const midnight = new Date(day);
    if (
      Number.isFinite(midnight.getTime()) &&
      midnight.toISOString().slice(0, 10) === day
    )
      return new Date(value).toISOString();
    return null;
  }
  if (!localShape.test(value)) return null;

  // Pacific local time uses either PDT or PST. Round-tripping rejects a skipped hour.
  // The first occurrence is used when clocks repeat an hour in autumn.
  for (const offset of ["-07:00", "-08:00"]) {
    const date = new Date(value + offset);
    if (Number.isFinite(date.valueOf()) && localInputValue(date) === value)
      return date.toISOString();
  }
  return null;
}

function first(query: RouteQuery, name: string) {
  const value = query[name];
  return typeof value === "string" ? value : "";
}

function vehicleType(value: string): VehicleType | undefined {
  return VEHICLE_TYPES.find((type) => type === value);
}

function defaultRange() {
  const today = new Date(localInputValue(new Date()).slice(0, 10));
  today.setUTCDate(today.getUTCDate() + 1);
  const tomorrow = today.toISOString().slice(0, 10);
  return { startsAt: tomorrow + "T10:00", endsAt: tomorrow + "T12:00" };
}

export function readSearch(query: RouteQuery) {
  const range = defaultRange();
  const startsAtText = first(query, "startsAt") || range.startsAt;
  const endsAtText = first(query, "endsAt") || range.endsAt;
  const startsAt = timeToIso(startsAtText);
  const endsAt = timeToIso(endsAtText);
  const typeInput = first(query, "type");
  const zone = first(query, "zone").trim();
  const maxRate = first(query, "maxRate");
  const type = vehicleType(typeInput);
  const maxHourlyRateCents =
    maxRate && /^\d{1,5}(\.\d{1,2})?$/.test(maxRate)
      ? Math.round(Number(maxRate) * 100)
      : undefined;

  let error = "";
  if (!startsAt || !endsAt)
    error = "Enter an arrival and departure in Pacific time.";
  else if (startsAt >= endsAt) error = "Departure must be after arrival.";
  else if (typeInput && !type) error = "Choose a supported vehicle type.";
  else if (zone && (zone.length < 2 || zone.length > 60))
    error = "Choose a valid area.";
  else if (maxRate && maxHourlyRateCents === undefined)
    error = "Enter a valid hourly rate in dollars.";

  const values = {
    startsAt: startsAt ? localInputValue(startsAt) : startsAtText,
    endsAt: endsAt ? localInputValue(endsAt) : endsAtText,
    type: type ?? "",
    zone,
    maxRate,
  };
  const filters: GarageSearch | null =
    startsAt && endsAt && !error
      ? { startsAt, endsAt, type, zone: zone || undefined, maxHourlyRateCents }
      : null;

  return { error, values, filters };
}

export type SearchValues = ReturnType<typeof readSearch>["values"];

export function searchPath(path: string, values: SearchValues) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (value) query.set(name, value);
  }
  const encoded = query.toString();
  return encoded ? path + "?" + encoded : path;
}
