import { z } from "zod";
import { BookingStatus } from "../generated/prisma/client";
import type { Prisma } from "../generated/prisma/client";

type ParkingWindow = { startsAt: Date; endsAt: Date };

export const parkingTimestamp = z.iso
  .datetime({ offset: true })
  .refine((value) => !/\.\d{4}/.test(value), {
    message: "Use at most millisecond precision.",
  })
  .transform((value) => new Date(value))
  .refine(
    (date) => date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999,
    { message: "Select a valid calendar year." },
  );

export function validParkingWindow({ startsAt, endsAt }: ParkingWindow) {
  // Failed field validation can leave an unparsed value in an object refinement.
  if (!(startsAt instanceof Date) || !(endsAt instanceof Date)) return true;
  return startsAt < endsAt;
}

export function withoutOverlappingBookings({
  startsAt,
  endsAt,
}: ParkingWindow): Prisma.BookingListRelationFilter {
  return {
    none: {
      status: { not: BookingStatus.EXPIRED },
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
    },
  };
}
