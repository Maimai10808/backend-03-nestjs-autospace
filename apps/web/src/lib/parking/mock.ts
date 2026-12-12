import "server-only";

import { randomInt, randomUUID } from "node:crypto";
import {
  VEHICLE_TYPES,
  type Actor,
  type Booking,
  type BookingInput,
  type BookingStatus,
  type Checkout,
  type Company,
  type Garage,
  type GarageSearch,
  type Quote,
  type Role,
  type Slot,
  type SlotBatch,
  type ValetTask,
  type VehicleType,
} from "@autospace/types";
import type { ParkingAdapter } from "./adapter";
import { ParkingError } from "./errors";
import { createSeedState, type ParkingState, type StoredBooking } from "./seed";

const runtime = globalThis as typeof globalThis & {
  autospaceMock?: ParkingState;
};
const hourMs = 60 * 60 * 1000;
const valetFeeCents = 700;
const timestamp =
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

type TimeRange = { start: number; end: number };
type Leg = ValetTask["leg"];

function data() {
  // Pages and Server Actions may be loaded separately but share this Node process.
  return (runtime.autospaceMock ??= createSeedState());
}

export function getDemoActor(id: string): Actor | undefined {
  const actor = data().actors.find((item) => item.id === id);
  return actor ? { ...actor } : undefined;
}

function requireRole(actor: Actor, role: Role) {
  const stored = data().actors.find(({ id }) => id === actor.id);
  if (!stored)
    throw new ParkingError(
      "UNAUTHENTICATED",
      "Select a demo account to continue.",
    );
  if (stored.role !== role)
    throw new ParkingError(
      "FORBIDDEN",
      "This action is unavailable for your role.",
    );
  return stored;
}

function publicGarage(id: string) {
  const garage = data().garages.find((item) => item.id === id);
  if (!garage) throw new ParkingError("NOT_FOUND", "Garage not found.");
  return garage;
}

function companyGarage(manager: Actor, id: string) {
  const garage = data().garages.find(
    (item) => item.id === id && item.companyId === manager.companyId,
  );
  if (!garage) throw new ParkingError("NOT_FOUND", "Garage not found.");
  return garage;
}

function parseTime(value: string) {
  if (typeof value !== "string" || !timestamp.test(value)) return NaN;
  const day = value.slice(0, 10);
  const midnight = new Date(day);
  if (
    !Number.isFinite(midnight.getTime()) ||
    midnight.toISOString().slice(0, 10) !== day
  )
    return NaN;
  return Date.parse(value);
}

function timeRange(startsAt: string, endsAt: string): TimeRange {
  const start = parseTime(startsAt);
  const end = parseTime(endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new ParkingError(
      "VALIDATION",
      "Choose a valid end time after the start time.",
    );
  }
  return { start, end };
}

function valueWithin(value: number, min: number, max: number) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function validateBounds(bounds: NonNullable<GarageSearch["bounds"]>) {
  if (
    !valueWithin(bounds.south, -90, 90) ||
    !valueWithin(bounds.north, bounds.south, 90) ||
    !valueWithin(bounds.west, -180, 180) ||
    !valueWithin(bounds.east, bounds.west, 180)
  ) {
    throw new ParkingError("VALIDATION", "Choose a valid map area.");
  }
}

function availableSlots(
  garage: Garage,
  range: TimeRange,
  type?: VehicleType,
  maxRate?: number,
) {
  return garage.slots
    .filter((slot) => {
      if (
        (type && slot.type !== type) ||
        (maxRate !== undefined && slot.hourlyRateCents > maxRate)
      )
        return false;
      // A reservation owns [start, end). Two reservations can touch at either endpoint.
      return !data().bookings.some(
        ({ booking }) =>
          booking.slotId === slot.id &&
          Date.parse(booking.startsAt) < range.end &&
          Date.parse(booking.endsAt) > range.start,
      );
    })
    .sort(
      (left, right) =>
        left.hourlyRateCents - right.hourlyRateCents ||
        left.id.localeCompare(right.id),
    );
}

function text(input: string, label: string, min: number, max: number) {
  const value = typeof input === "string" ? input.trim() : "";
  if (value.length < min || value.length > max) {
    throw new ParkingError(
      "VALIDATION",
      label + " must be between " + min + " and " + max + " characters.",
    );
  }
  return value;
}

function optionalLocation(input: string | undefined, label: string) {
  if (typeof input === "string" && !input.trim()) return undefined;
  return input === undefined ? undefined : text(input, label, 1, 160);
}

function validBookingInput(input: BookingInput) {
  const range = timeRange(input.startsAt, input.endsAt);
  if (!VEHICLE_TYPES.includes(input.type))
    throw new ParkingError("VALIDATION", "Choose a vehicle type.");
  const vehiclePlate = text(
    input.vehiclePlate,
    "Vehicle plate",
    2,
    16,
  ).toUpperCase();
  const phone = text(input.phone, "Phone", 7, 32);
  const digits = phone.replace(/\D/g, "");
  if (
    !/^[A-Z0-9 -]+$/.test(vehiclePlate) ||
    !/^[+\d(). -]+$/.test(phone) ||
    digits.length < 7 ||
    digits.length > 15
  ) {
    throw new ParkingError(
      "VALIDATION",
      "Enter a valid vehicle plate and phone number.",
    );
  }
  return {
    range,
    input: {
      garageId: input.garageId,
      startsAt: new Date(range.start).toISOString(),
      endsAt: new Date(range.end).toISOString(),
      type: input.type,
      vehiclePlate,
      phone,
      pickupLocation: optionalLocation(input.pickupLocation, "Pickup location"),
      dropoffLocation: optionalLocation(
        input.dropoffLocation,
        "Return location",
      ),
    } satisfies BookingInput,
  };
}

function bookingPrice(
  slot: Slot,
  range: TimeRange,
  input: BookingInput,
): Quote {
  const parkingCents = Math.ceil(
    slot.hourlyRateCents * ((range.end - range.start) / hourMs),
  );
  const pickupCents = input.pickupLocation ? valetFeeCents : 0;
  const dropoffCents = input.dropoffLocation ? valetFeeCents : 0;
  const totalCents = parkingCents + pickupCents + dropoffCents;
  if (!Number.isSafeInteger(totalCents))
    throw new ParkingError("VALIDATION", "Choose a shorter parking time.");
  return {
    parkingCents,
    pickupCents,
    dropoffCents,
    totalCents,
    currency: "USD",
  };
}

function cheapestSlot(garage: Garage, range: TimeRange, vehicle: VehicleType) {
  const [slot] = availableSlots(garage, range, vehicle);
  if (!slot)
    throw new ParkingError(
      "CONFLICT",
      "No matching parking spaces remain for this time.",
    );
  return slot;
}

function currentBooking(id: string) {
  const result = data().bookings.find(({ booking }) => booking.id === id);
  if (!result) throw new ParkingError("NOT_FOUND", "Booking not found.");
  return result;
}

function customerCheckout(customer: Actor, id: string) {
  const stored = data().checkouts.find(
    (item) => item.checkout.id === id && item.customerId === customer.id,
  );
  if (!stored) throw new ParkingError("NOT_FOUND", "Checkout not found.");
  return stored.checkout;
}

function viewBooking(stored: StoredBooking, revealCode = false) {
  const booking = structuredClone(stored.booking);
  if (!revealCode) delete booking.handoffCode;
  return booking;
}

function recordStatus(booking: Booking, status: BookingStatus, actor: Actor) {
  booking.status = status;
  booking.timeline.push({
    id: randomUUID(),
    status,
    at: new Date().toISOString(),
    actorName: actor.name,
  });
}

function makeSlots(batch: SlotBatch): Slot[] {
  if (
    !VEHICLE_TYPES.includes(batch.type) ||
    !Number.isInteger(batch.count) ||
    batch.count < 1 ||
    batch.count > 100 ||
    !Number.isSafeInteger(batch.hourlyRateCents) ||
    batch.hourlyRateCents < 0
  ) {
    throw new ParkingError(
      "VALIDATION",
      "Choose a vehicle type, 1 to 100 slots, and a price in whole cents.",
    );
  }
  const { type, count, hourlyRateCents, lengthCm, widthCm, heightCm } = batch;
  for (const dimension of [lengthCm, widthCm, heightCm]) {
    if (
      dimension !== undefined &&
      (!Number.isSafeInteger(dimension) || dimension <= 0)
    ) {
      throw new ParkingError(
        "VALIDATION",
        "Slot dimensions must be positive whole centimeters.",
      );
    }
  }
  return Array.from({ length: count }, () => ({
    id: randomUUID(),
    type,
    hourlyRateCents,
    lengthCm,
    widthCm,
    heightCm,
  }));
}

const legRules = {
  pickup: {
    available: "BOOKED",
    claimed: "VALET_ASSIGNED_FOR_CHECK_IN",
    ready: "VALET_ASSIGNED_FOR_CHECK_IN",
    done: "VALET_PICKED_UP",
  },
  return: {
    available: "CHECKED_IN",
    claimed: "VALET_ASSIGNED_FOR_CHECK_OUT",
    ready: "CHECKED_OUT",
    done: "VALET_RETURNED",
  },
} satisfies Record<
  Leg,
  Record<"available" | "claimed" | "ready" | "done", BookingStatus>
>;

function legLocation(booking: Booking, leg: Leg) {
  return leg === "pickup" ? booking.pickupLocation : booking.dropoffLocation;
}

function valetBooking(valet: Actor, id: string, leg: Leg) {
  const stored = currentBooking(id);
  if (
    stored.booking.companyId !== valet.companyId ||
    !legLocation(stored.booking, leg)
  ) {
    throw new ParkingError("NOT_FOUND", "Valet task not found.");
  }
  return stored;
}

function page<T>(items: T[], skip = 0, take = 20) {
  return { total: items.length, items: items.slice(skip, skip + take) };
}

export const mockParking: ParkingAdapter = {
  async listGarageAreas() {
    return [...new Set(data().garages.map(({ zone }) => zone))].sort();
  },

  async searchGarages(query) {
    const range = timeRange(query.startsAt, query.endsAt);
    if (query.type !== undefined && !VEHICLE_TYPES.includes(query.type)) {
      throw new ParkingError("VALIDATION", "Choose a vehicle type.");
    }
    if (
      query.maxHourlyRateCents !== undefined &&
      (!Number.isSafeInteger(query.maxHourlyRateCents) ||
        query.maxHourlyRateCents < 0)
    ) {
      throw new ParkingError(
        "VALIDATION",
        "Choose a nonnegative maximum price.",
      );
    }
    if (query.bounds) validateBounds(query.bounds);

    return data().garages.flatMap((garage) => {
      if (query.zone && query.zone !== garage.zone) return [];
      if (
        query.bounds &&
        (!valueWithin(
          garage.latitude,
          query.bounds.south,
          query.bounds.north,
        ) ||
          !valueWithin(garage.longitude, query.bounds.west, query.bounds.east))
      )
        return [];

      const slots = availableSlots(
        garage,
        range,
        query.type,
        query.maxHourlyRateCents,
      );
      const availability = VEHICLE_TYPES.flatMap((type) => {
        const matches = slots.filter((slot) => slot.type === type);
        return matches.length
          ? [
              {
                type,
                count: matches.length,
                hourlyRateCents: matches[0].hourlyRateCents,
              },
            ]
          : [];
      });
      return availability.length
        ? [{ ...structuredClone(garage), availability }]
        : [];
    });
  },

  async getGarage(id, window) {
    const garage = structuredClone(publicGarage(id));
    const result = (await mockParking.searchGarages(window)).find(
      (row) => row.id === id,
    );
    return {
      ...garage,
      supportedTypes: VEHICLE_TYPES.filter((type) =>
        garage.slots.some((slot) => slot.type === type),
      ),
      availability: result?.availability ?? [],
    };
  },

  async quote(actor, bookingInput) {
    requireRole(actor, "customer");
    const { input, range } = validBookingInput(bookingInput);
    const garage = publicGarage(input.garageId);
    return bookingPrice(cheapestSlot(garage, range, input.type), range, input);
  },

  async startCheckout(actor, bookingInput) {
    const customer = requireRole(actor, "customer");
    const { input, range } = validBookingInput(bookingInput);
    const garage = publicGarage(input.garageId);
    const fingerprint = JSON.stringify(input);
    const existing = data().checkouts.find(
      (item) =>
        item.customerId === customer.id &&
        item.fingerprint === fingerprint &&
        (item.checkout.status === "PENDING" ||
          item.checkout.status === "CONFIRMED"),
    );
    if (existing) return structuredClone(existing.checkout);

    const quote = bookingPrice(
      cheapestSlot(garage, range, input.type),
      range,
      input,
    );
    const checkout: Checkout = {
      id: randomUUID(),
      input,
      quote,
      garageName: garage.name,
      status: "PENDING",
    };
    data().checkouts.push({ checkout, customerId: customer.id, fingerprint });
    return structuredClone(checkout);
  },

  async getCheckout(actor, id) {
    return structuredClone(
      customerCheckout(requireRole(actor, "customer"), id),
    );
  },

  async completeCheckout(actor, id, outcome) {
    const customer = requireRole(actor, "customer");
    const checkout = customerCheckout(customer, id);
    if (checkout.status !== "PENDING") return structuredClone(checkout);
    if (outcome === "failure" || outcome === "cancel") {
      checkout.status = outcome === "failure" ? "FAILED" : "CANCELLED";
      return structuredClone(checkout);
    }
    if (outcome !== "success")
      throw new ParkingError("VALIDATION", "Choose a demo payment outcome.");

    const input = checkout.input;
    const range = timeRange(input.startsAt, input.endsAt);
    let slot: Slot;
    let garage: Garage;
    try {
      garage = publicGarage(input.garageId);
      slot = cheapestSlot(garage, range, input.type);
      const quote = bookingPrice(slot, range, input);
      if (quote.totalCents !== checkout.quote.totalCents) {
        throw new ParkingError(
          "CONFLICT",
          "The parking price changed. Start a new checkout to review it.",
        );
      }
    } catch (error) {
      if (error instanceof ParkingError) checkout.status = "FAILED";
      throw error;
    }

    // With no await between the availability check and commit, concurrent calls
    // in this Node process cannot allocate the same slot or duplicate a checkout.
    const booking: Booking = {
      ...input,
      id: randomUUID(),
      garageName: garage.name,
      companyId: garage.companyId,
      customerId: customer.id,
      customerName: customer.name,
      slotId: slot.id,
      status: "BOOKED",
      quote: checkout.quote,
      timeline: [],
      handoffCode:
        input.pickupLocation || input.dropoffLocation
          ? String(randomInt(100000, 1000000))
          : undefined,
    };
    recordStatus(booking, "BOOKED", customer);
    data().bookings.unshift({ booking, assignments: {} });
    checkout.bookingId = booking.id;
    checkout.status = "CONFIRMED";
    return structuredClone(checkout);
  },

  async listMyBookings(actor, skip, take) {
    const customer = requireRole(actor, "customer");
    return page(
      data()
        .bookings.filter(({ booking }) => booking.customerId === customer.id)
        .map(({ booking }) => ({
          ...booking,
          totalCents: booking.quote.totalCents,
        })),
      skip,
      take,
    );
  },

  async getBooking(actor, id) {
    const customer = requireRole(actor, "customer");
    const result = currentBooking(id);
    if (result.booking.customerId !== customer.id)
      throw new ParkingError("NOT_FOUND", "Booking not found.");
    return viewBooking(result, true);
  },

  async getCompany(actor) {
    const manager = requireRole(actor, "manager");
    const company = data().companies.find(({ id }) => id === manager.companyId);
    return company ? { ...company } : null;
  },

  async createCompany(actor, companyName) {
    const manager = requireRole(actor, "manager");
    if (manager.companyId)
      throw new ParkingError("CONFLICT", "You already manage a company.");
    const name = text(companyName, "Company name", 2, 75);
    if (
      data().companies.some(
        (company) => company.name.toLowerCase() === name.toLowerCase(),
      )
    ) {
      throw new ParkingError(
        "CONFLICT",
        "This company name is already in use.",
      );
    }
    const company: Company = { id: randomUUID(), name };
    data().companies.push(company);
    manager.companyId = company.id;
    return { ...company };
  },

  async listCompanyGarages(actor) {
    const manager = requireRole(actor, "manager");
    return structuredClone(
      data().garages.filter(({ companyId }) => companyId === manager.companyId),
    );
  },

  async createGarage(actor, input) {
    const manager = requireRole(actor, "manager");
    if (!manager.companyId)
      throw new ParkingError("FORBIDDEN", "Create a company first.");
    if (
      !valueWithin(input.latitude, -90, 90) ||
      !valueWithin(input.longitude, -180, 180)
    ) {
      throw new ParkingError(
        "VALIDATION",
        "Enter valid latitude and longitude.",
      );
    }
    if (!Array.isArray(input.slots) || input.slots.length > 20) {
      throw new ParkingError(
        "VALIDATION",
        "Submit no more than 20 slot groups.",
      );
    }
    const name = text(input.name, "Garage name", 2, 75);
    const id = randomUUID();
    const garage: Garage = {
      id,
      name,
      companyId: manager.companyId,
      description: text(input.description, "Description", 0, 400),
      address: text(input.address, "Address", 2, 160),
      zone: text(input.zone, "Zone", 2, 60),
      latitude: input.latitude,
      longitude: input.longitude,
      verified: false,
      slots: input.slots.flatMap(makeSlots),
    };
    data().garages.push(garage);
    return structuredClone(garage);
  },

  async addSlots(actor, garageId, batch) {
    const manager = requireRole(actor, "manager");
    const garage = companyGarage(manager, garageId);
    garage.slots.push(...makeSlots(batch));
    return structuredClone(garage);
  },

  async getCompanyGarage(actor, id) {
    const manager = requireRole(actor, "manager");
    return structuredClone(
      data().garages.find(
        (g) => g.companyId === manager.companyId && g.id === id,
      ) ?? null,
    );
  },

  async listCompanyBookings(actor, garageId, skip, take) {
    const manager = requireRole(actor, "manager");
    if (garageId !== undefined) companyGarage(manager, garageId);
    return page(
      data()
        .bookings.filter(
          ({ booking }) =>
            booking.companyId === manager.companyId &&
            (garageId === undefined || booking.garageId === garageId),
        )
        .map((stored) => ({
          ...viewBooking(stored),
          hasPickup: !!stored.booking.pickupLocation,
          hasDropoff: !!stored.booking.dropoffLocation,
        })),
      skip,
      take,
    );
  },

  async recordVisit(actor, id, action) {
    const manager = requireRole(actor, "manager");
    const stored = currentBooking(id);
    const { booking } = stored;
    if (booking.companyId !== manager.companyId)
      throw new ParkingError("NOT_FOUND", "Booking not found.");
    if (action === "check-in") {
      const ready = booking.pickupLocation ? "VALET_PICKED_UP" : "BOOKED";
      if (booking.status !== ready)
        throw new ParkingError(
          "INVALID_TRANSITION",
          "This booking is not ready to check in.",
        );
      recordStatus(booking, "CHECKED_IN", manager);
    } else if (action === "check-out") {
      const ready = booking.dropoffLocation
        ? "VALET_ASSIGNED_FOR_CHECK_OUT"
        : "CHECKED_IN";
      if (booking.status !== ready)
        throw new ParkingError(
          "INVALID_TRANSITION",
          "This booking is not ready to check out.",
        );
      recordStatus(booking, "CHECKED_OUT", manager);
    } else {
      throw new ParkingError("VALIDATION", "Choose check-in or check-out.");
    }
    return viewBooking(stored);
  },

  async listValetTasks(actor) {
    const valet = requireRole(actor, "valet");
    const legs: Leg[] = ["pickup", "return"];
    return data()
      .bookings.filter(({ booking }) => booking.companyId === valet.companyId)
      .flatMap(({ booking, assignments }) =>
        legs.flatMap((leg): ValetTask[] => {
          const location = legLocation(booking, leg);
          const assigned = assignments[leg];
          if (!location) return [];
          if (assigned && assigned.valetId !== valet.id) return [];
          if (!assigned && booking.status !== legRules[leg].available)
            return [];

          return [
            {
              bookingId: booking.id,
              leg,
              garageName: booking.garageName,
              scheduledAt: leg === "pickup" ? booking.startsAt : booking.endsAt,
              location,
              status: assigned?.completed
                ? "COMPLETED"
                : assigned
                  ? "ASSIGNED"
                  : "AVAILABLE",
              bookingStatus: booking.status,
              assignedToMe: Boolean(assigned),
            },
          ];
        }),
      )
      .sort((left, right) => left.scheduledAt.localeCompare(right.scheduledAt));
  },

  async claimValetTask(actor, id, leg) {
    const valet = requireRole(actor, "valet");
    if (!(leg === "pickup" || leg === "return"))
      throw new ParkingError("VALIDATION", "Choose a valid valet trip.");
    const stored = valetBooking(valet, id, leg);
    if (stored.assignments[leg])
      throw new ParkingError(
        "CONFLICT",
        "This valet trip has already been claimed.",
      );
    if (stored.booking.status !== legRules[leg].available) {
      throw new ParkingError(
        "INVALID_TRANSITION",
        "This valet trip is not ready to claim.",
      );
    }
    stored.assignments[leg] = { valetId: valet.id, completed: false };
    recordStatus(stored.booking, legRules[leg].claimed, valet);
  },

  async completeValetTask(actor, id, leg, code) {
    const valet = requireRole(actor, "valet");
    if (!(leg === "pickup" || leg === "return"))
      throw new ParkingError("VALIDATION", "Choose a valid valet trip.");
    const stored = valetBooking(valet, id, leg);
    const assigned = stored.assignments[leg];
    if (!assigned || assigned.valetId !== valet.id)
      throw new ParkingError(
        "FORBIDDEN",
        "This valet trip is not assigned to you.",
      );
    if (assigned.completed || stored.booking.status !== legRules[leg].ready) {
      throw new ParkingError(
        "INVALID_TRANSITION",
        "This valet trip is not ready to complete.",
      );
    }
    if (code !== stored.booking.handoffCode || !/^\d{6}$/.test(code)) {
      throw new ParkingError(
        "VALIDATION",
        "Enter the customer's six-digit handoff code.",
      );
    }
    assigned.completed = true;
    recordStatus(stored.booking, legRules[leg].done, valet);
  },

  async listAdminGarages(actor, verified, skip, take) {
    requireRole(actor, "admin");
    return page(
      data()
        .garages.filter((g) => g.verified === verified)
        .map((g) => ({
          ...structuredClone(g),
          companyName: data().companies.find((c) => c.id === g.companyId)?.name,
          slotCount: g.slots.length,
        })),
      skip,
      take,
    );
  },

  async setGarageVerified(actor, id, verified) {
    requireRole(actor, "admin");
    const garage = data().garages.find((item) => item.id === id);
    if (!garage) throw new ParkingError("NOT_FOUND", "Garage not found.");
    if (typeof verified !== "boolean")
      throw new ParkingError("VALIDATION", "Choose a review decision.");
    garage.verified = verified;
    return structuredClone(garage);
  },
};
