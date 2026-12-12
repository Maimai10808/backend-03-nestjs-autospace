import { VEHICLE_TYPES } from "@autospace/types";
import { z } from "zod";
import { timeToIso } from "./search-query";

export const bookingSchema = z
  .object({
    startsAt: z
      .string()
      .refine(
        (value) => timeToIso(value) !== null,
        "Enter a valid arrival time.",
      ),
    endsAt: z
      .string()
      .refine(
        (value) => timeToIso(value) !== null,
        "Enter a valid departure time.",
      ),
    type: z.enum(VEHICLE_TYPES, { error: "Choose an available vehicle type." }),
    vehiclePlate: z
      .string()
      .trim()
      .min(2, "Enter a vehicle plate.")
      .max(16, "Use 16 characters or fewer.")
      .regex(/^[A-Za-z0-9 -]+$/, "Use letters, numbers, spaces or hyphens."),
    phone: z
      .string()
      .trim()
      .min(7, "Enter a phone number.")
      .max(24, "Use 24 characters or fewer.")
      .refine(
        (value) =>
          /^[+\d(). -]+$/.test(value) &&
          /^\d{7,15}$/.test(value.replace(/\D/g, "")),
        "Enter a phone number with 7–15 digits.",
      ),
    pickupLocation: z.string().trim().max(160, "Use 160 characters or fewer."),
    dropoffLocation: z.string().trim().max(160, "Use 160 characters or fewer."),
  })
  .refine(
    (value) => {
      const startsAt = timeToIso(value.startsAt);
      const endsAt = timeToIso(value.endsAt);
      return startsAt !== null && endsAt !== null && startsAt < endsAt;
    },
    { path: ["endsAt"], message: "Departure must be after arrival." },
  );

export type BookingDraft = z.infer<typeof bookingSchema>;
