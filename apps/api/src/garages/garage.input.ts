import { z } from "zod";
import { VehicleType } from "../generated/prisma/client";

const maxInt = 2_147_483_647;
const dimension = z.number().int().min(1).max(maxInt).nullish();

export const garageIdSchema = z.uuid();

export const slotBatchSchema = z.strictObject({
  type: z.enum(VehicleType),
  count: z.number().int().min(1).max(100),
  hourlyRateCents: z.number().int().min(0).max(maxInt),
  lengthCm: dimension,
  widthCm: dimension,
  heightCm: dimension,
});

export const createGarageSchema = z.strictObject({
  name: z.string().trim().min(2).max(75),
  description: z
    .string()
    .trim()
    .max(400)
    .nullish()
    .transform((value) => value ?? ""),
  address: z.string().trim().min(2).max(160),
  zone: z.string().trim().min(2).max(60),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  slots: z.array(slotBatchSchema).min(1).max(20),
});

export type GarageDraft = z.infer<typeof createGarageSchema>;
export type SlotBatch = z.infer<typeof slotBatchSchema>;
