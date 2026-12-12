import { z } from "zod";
import { VehicleType } from "../generated/prisma/client";

const timestamp = z.iso
  .datetime({ offset: true })
  .refine((value) => !/\.\d{4}/.test(value), {
    message: "Use at most millisecond precision.",
  })
  .transform((value) => new Date(value))
  .refine(
    (date) => date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999,
    {
      message: "Select a valid calendar year.",
    },
  );

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const boundsSchema = z
  .strictObject({
    north: latitude,
    south: latitude,
    east: longitude,
    west: longitude,
  })
  .refine(({ north, south, east, west }) => south <= north && west <= east, {
    message: "Choose valid map bounds.",
  });

export const garageSearchSchema = z
  .strictObject({
    startsAt: timestamp,
    endsAt: timestamp,
    zone: z.string().trim().min(1).max(60).nullish(),
    type: z.enum(VehicleType).nullish(),
    maxHourlyRateCents: z.number().int().min(0).max(2_147_483_647).nullish(),
    bounds: boundsSchema.nullish(),
  })
  .refine(({ startsAt, endsAt }) => startsAt < endsAt, {
    path: ["endsAt"],
    message: "Choose an end time after the start time.",
  });

export type GarageSearchCriteria = z.infer<typeof garageSearchSchema>;
