import { z } from "zod";
import { VehicleType } from "../generated/prisma/client";
import { parkingTimestamp, validParkingWindow } from "../parking/availability";

const location = z
  .string()
  .trim()
  .max(160)
  .nullish()
  .transform((value) => value || undefined);

const quoteFields = {
  pickupLocation: location,
  dropoffLocation: location,
  garageId: z.uuid(),
  type: z.enum(VehicleType),
  startsAt: parkingTimestamp.pipe(
    z.date().refine((startsAt) => startsAt.getTime() > Date.now(), {
      message: "Choose a start time in the future.",
    }),
  ),
  endsAt: parkingTimestamp,
};

const bookingFields = {
  ...quoteFields,
  expectedTotalCents: z.number().int().min(0).max(2_147_483_647).nullish(),
  vehiclePlate: z.string().trim().min(1).max(16),
  phone: z
    .string()
    .trim()
    .min(7)
    .max(24)
    .regex(/^\+?[\d() .-]*\d[\d() .-]*$/),
};

const parkingWindowError = {
  path: ["endsAt"],
  message: "Choose an end time after the start time.",
};

export const quoteSchema = z
  .strictObject(quoteFields)
  .refine(validParkingWindow, parkingWindowError);
export type QuoteDraft = z.infer<typeof quoteSchema>;

export const createBookingSchema = z
  .strictObject(bookingFields)
  .refine(validParkingWindow, parkingWindowError);
export const createCheckoutSchema = z
  .strictObject({
    ...bookingFields,
    requestId: z.uuid(),
    startsAt: parkingTimestamp,
  })
  .refine(validParkingWindow, parkingWindowError);

export type BookingDraft = z.infer<typeof createBookingSchema>;
