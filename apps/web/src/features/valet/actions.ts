"use server";

import type { ValetTask } from "@autospace/types";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parking } from "@/lib/parking/adapter";
import { ParkingError } from "@/lib/parking/errors";
import { requireActor } from "@/lib/parking/session";

export type TaskActionState = { error?: string; success?: string };

export async function claimTaskAction(
  bookingId: string,
  leg: ValetTask["leg"],
): Promise<TaskActionState> {
  const actor = await requireActor("valet");
  try {
    await parking.claimValetTask(actor, bookingId, leg);
  } catch (error) {
    if (error instanceof ParkingError) return { error: error.message };
    throw error;
  }
  revalidatePath("/valet");
  revalidatePath("/manager");
  revalidatePath("/manager/garages/[garageId]", "page");
  revalidatePath("/bookings");
  revalidatePath(`/bookings/${encodeURIComponent(bookingId)}`);
  redirect("/valet?view=mine");
}

export async function completeTaskAction(
  bookingId: string,
  leg: ValetTask["leg"],
  _: TaskActionState,
  form: FormData,
): Promise<TaskActionState> {
  const actor = await requireActor("valet");
  const code = form.get("code");
  if (typeof code !== "string" || !/^\d{6}$/.test(code.trim())) {
    return { error: "Enter the six-digit handoff code." };
  }
  try {
    await parking.completeValetTask(actor, bookingId, leg, code.trim());
  } catch (error) {
    if (error instanceof ParkingError) return { error: error.message };
    throw error;
  }
  revalidatePath("/valet");
  revalidatePath("/manager");
  revalidatePath("/manager/garages/[garageId]", "page");
  revalidatePath("/bookings");
  revalidatePath(`/bookings/${encodeURIComponent(bookingId)}`);
  return {
    success: leg === "pickup" ? "Pickup confirmed." : "Return confirmed.",
  };
}
