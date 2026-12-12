"use server";

import { revalidatePath } from "next/cache";
import { parking } from "@/lib/parking/adapter";
import { ParkingError } from "@/lib/parking/errors";
import { requireActor } from "@/lib/parking/session";

export type VerificationState = { error?: string; success?: string };

export async function verifyGarageAction(
  garageId: string,
  verified: boolean,
): Promise<VerificationState> {
  const actor = await requireActor("admin");
  try {
    await parking.setGarageVerified(actor, garageId, verified);
  } catch (error) {
    if (error instanceof ParkingError) return { error: error.message };
    throw error;
  }
  revalidatePath("/admin");
  revalidatePath(`/admin/garages/${encodeURIComponent(garageId)}`);
  revalidatePath("/manager");
  revalidatePath(`/manager/garages/${encodeURIComponent(garageId)}`);
  revalidatePath("/search");
  revalidatePath(`/garages/${encodeURIComponent(garageId)}`);
  return { success: verified ? "Garage verified." : "Verification removed." };
}
