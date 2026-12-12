"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  VEHICLE_TYPES,
  type GarageInput,
  type SlotBatch,
  type VehicleType,
} from "@autospace/types";
import { parking } from "@/lib/parking/adapter";
import { ParkingError } from "@/lib/parking/errors";
import { requireActor } from "@/lib/parking/session";

export type ManagerFormState = { error?: string; success?: string };

class FormInputError extends Error {}

function text(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function required(form: FormData, key: string, label: string) {
  const value = text(form, key);
  if (!value) throw new FormInputError(`${label} is required.`);
  return value;
}

function readBatch(form: FormData, prefix: string): SlotBatch {
  const type = text(form, `${prefix}.type`);
  if (!VEHICLE_TYPES.some((option) => option === type)) {
    throw new FormInputError("Select a vehicle type for each batch.");
  }

  const quantity = required(form, `${prefix}.count`, "Number of slots");
  const count = Number(quantity);
  if (
    !/^\d+$/.test(quantity) ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > 100
  ) {
    throw new FormInputError("Enter 1 to 100 slots per batch.");
  }

  const rate = required(form, `${prefix}.hourlyRate`, "Hourly rate");
  const hourlyRateCents = Math.round(Number(rate) * 100);
  if (
    !/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(rate) ||
    !Number.isSafeInteger(hourlyRateCents) ||
    hourlyRateCents < 0 ||
    hourlyRateCents > 2_147_483_647
  ) {
    throw new FormInputError(
      "Enter $0 to $21,474,836.47 with up to two decimal places.",
    );
  }

  function dimension(name: string) {
    const value = text(form, `${prefix}.${name}`);
    if (!value) return undefined;
    const number = Number(value);
    if (
      !/^\d+$/.test(value) ||
      !Number.isSafeInteger(number) ||
      number < 1 ||
      number > 2_147_483_647
    ) {
      throw new FormInputError(
        "Enter dimensions as positive whole centimetres.",
      );
    }
    return number;
  }

  return {
    type: type as VehicleType,
    count,
    hourlyRateCents,
    lengthCm: dimension("lengthCm"),
    widthCm: dimension("widthCm"),
    heightCm: dimension("heightCm"),
  };
}

function readGarage(form: FormData): GarageInput {
  const latitude = Number(required(form, "latitude", "Latitude"));
  const longitude = Number(required(form, "longitude", "Longitude"));
  if (
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) ||
    Math.abs(longitude) > 180
  ) {
    throw new FormInputError(
      "Enter latitude from −90 to 90 and longitude from −180 to 180.",
    );
  }

  const batches = form.getAll("batchId");
  if (
    !batches.length ||
    batches.length > 20 ||
    new Set(batches).size !== batches.length ||
    batches.some((id) => typeof id !== "string" || !/^\d+$/.test(id))
  ) {
    throw new FormInputError("Add between one and twenty slot batches.");
  }

  return {
    name: required(form, "name", "Garage name"),
    description: text(form, "description"),
    address: required(form, "address", "Street address"),
    zone: required(form, "zone", "Area"),
    latitude,
    longitude,
    slots: batches.map((id) => readBatch(form, `batch.${id}`)),
  };
}

function formError(error: unknown): ManagerFormState {
  if (error instanceof FormInputError || error instanceof ParkingError) {
    return { error: error.message };
  }
  throw error;
}

export async function createCompanyAction(
  _: ManagerFormState,
  form: FormData,
): Promise<ManagerFormState> {
  const actor = await requireActor("manager");
  try {
    await parking.createCompany(actor, required(form, "name", "Company name"));
  } catch (error) {
    return formError(error);
  }
  revalidatePath("/manager");
  return { success: "Company created." };
}

export async function createGarageAction(
  _: ManagerFormState,
  form: FormData,
): Promise<ManagerFormState> {
  const actor = await requireActor("manager");
  let garageId: string;
  try {
    const garage = await parking.createGarage(actor, readGarage(form));
    garageId = garage.id;
  } catch (error) {
    return formError(error);
  }
  revalidatePath("/manager");
  revalidatePath("/admin");
  revalidatePath("/search");
  redirect(`/manager/garages/${encodeURIComponent(garageId)}`);
}

export async function addSlotsAction(
  garageId: string,
  _: ManagerFormState,
  form: FormData,
): Promise<ManagerFormState> {
  const actor = await requireActor("manager");
  try {
    await parking.addSlots(actor, garageId, readBatch(form, "batch.0"));
  } catch (error) {
    return formError(error);
  }
  revalidatePath("/manager");
  revalidatePath(`/manager/garages/${encodeURIComponent(garageId)}`);
  revalidatePath("/search");
  revalidatePath(`/garages/${encodeURIComponent(garageId)}`);
  return { success: "Slots added." };
}

export async function recordVisitAction(
  bookingId: string,
  action: "check-in" | "check-out",
): Promise<ManagerFormState> {
  const actor = await requireActor("manager");
  try {
    await parking.recordVisit(actor, bookingId, action);
  } catch (error) {
    return formError(error);
  }
  revalidatePath("/manager");
  revalidatePath("/manager/garages/[garageId]", "page");
  revalidatePath("/valet");
  revalidatePath("/bookings");
  revalidatePath(`/bookings/${encodeURIComponent(bookingId)}`);
  return {
    success:
      action === "check-in" ? "Vehicle checked in." : "Vehicle checked out.",
  };
}
