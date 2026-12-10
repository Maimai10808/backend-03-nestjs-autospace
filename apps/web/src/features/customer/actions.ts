"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { parking } from "@/lib/parking/adapter";
import { ParkingError } from "@/lib/parking/errors";
import { requireActor } from "@/lib/parking/session";
import { bookingSchema } from "./booking-schema";
import { timeToIso } from "./search-query";

export type CustomerActionState = { error?: string };

export async function startCheckoutAction(
  garageId: string,
  _previous: CustomerActionState,
  form: FormData,
): Promise<CustomerActionState> {
  const actor = await requireActor("customer", "/garages/" + garageId);
  const parsed = bookingSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const input = parsed.data;
  const startsAt = timeToIso(input.startsAt);
  const endsAt = timeToIso(input.endsAt);
  if (!startsAt || !endsAt)
    return { error: "Enter valid arrival and departure times." };

  let path: string;
  try {
    const checkout = await parking.startCheckout(actor, {
      ...input,
      garageId,
      startsAt,
      endsAt,
      pickupLocation: input.pickupLocation || undefined,
      dropoffLocation: input.dropoffLocation || undefined,
    });
    path = checkout.bookingId
      ? "/bookings/" + checkout.bookingId
      : "/checkout/" + checkout.id;
  } catch (error) {
    if (error instanceof ParkingError) return { error: error.message };
    throw error;
  }
  redirect(path);
}

const outcomeSchema = z.enum(["success", "failure", "cancel"]);

export async function completeCheckoutAction(
  checkoutId: string,
  _previous: CustomerActionState,
  form: FormData,
): Promise<CustomerActionState> {
  const actor = await requireActor("customer", "/checkout/" + checkoutId);
  const outcome = outcomeSchema.safeParse(form.get("outcome"));
  if (!outcome.success) return { error: "Choose a demo payment outcome." };

  let bookingId: string | undefined;
  try {
    const checkout = await parking.completeCheckout(
      actor,
      checkoutId,
      outcome.data,
    );
    bookingId = checkout.bookingId;
  } catch (error) {
    if (error instanceof ParkingError) return { error: error.message };
    throw error;
  }

  revalidatePath("/checkout/" + checkoutId);
  if (bookingId) {
    revalidatePath("/bookings");
    revalidatePath("/search");
    redirect("/bookings/" + bookingId);
  }
  redirect("/checkout/" + checkoutId);
}

export async function retryCheckoutAction(
  checkoutId: string,
): Promise<CustomerActionState> {
  const actor = await requireActor("customer", "/checkout/" + checkoutId);
  let path: string;
  try {
    const previous = await parking.getCheckout(actor, checkoutId);
    const checkout = await parking.startCheckout(actor, previous.input);
    path = checkout.bookingId
      ? "/bookings/" + checkout.bookingId
      : "/checkout/" + checkout.id;
  } catch (error) {
    if (error instanceof ParkingError) return { error: error.message };
    throw error;
  }
  redirect(path);
}
