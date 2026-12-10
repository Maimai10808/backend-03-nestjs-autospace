import "server-only";

import type {
  Actor,
  Booking,
  BookingInput,
  Checkout,
  Company,
  Garage,
  GarageInput,
  GarageResult,
  GarageSearch,
  Quote,
  SlotBatch,
  ValetTask,
} from "@autospace/types";
import { mockParking } from "./mock";

export interface ParkingAdapter {
  listGarageAreas(): Promise<string[]>;
  searchGarages(query: GarageSearch): Promise<GarageResult[]>;
  getGarage(id: string): Promise<Garage>;
  quote(actor: Actor, input: BookingInput): Promise<Quote>;
  startCheckout(actor: Actor, input: BookingInput): Promise<Checkout>;
  getCheckout(actor: Actor, id: string): Promise<Checkout>;
  completeCheckout(
    actor: Actor,
    id: string,
    outcome: "success" | "failure" | "cancel",
  ): Promise<Checkout>;
  listMyBookings(actor: Actor): Promise<Booking[]>;
  getBooking(actor: Actor, id: string): Promise<Booking>;
  getCompany(actor: Actor): Promise<Company | null>;
  createCompany(actor: Actor, name: string): Promise<Company>;
  listCompanyGarages(actor: Actor): Promise<Garage[]>;
  createGarage(actor: Actor, input: GarageInput): Promise<Garage>;
  addSlots(actor: Actor, garageId: string, batch: SlotBatch): Promise<Garage>;
  listCompanyBookings(actor: Actor, garageId?: string): Promise<Booking[]>;
  recordVisit(
    actor: Actor,
    id: string,
    action: "check-in" | "check-out",
  ): Promise<Booking>;
  listValetTasks(actor: Actor): Promise<ValetTask[]>;
  claimValetTask(
    actor: Actor,
    id: string,
    leg: ValetTask["leg"],
  ): Promise<void>;
  completeValetTask(
    actor: Actor,
    id: string,
    leg: ValetTask["leg"],
    code: string,
  ): Promise<void>;
  listAdminGarages(actor: Actor): Promise<Garage[]>;
  setGarageVerified(
    actor: Actor,
    id: string,
    verified: boolean,
  ): Promise<Garage>;
}

export const parking: ParkingAdapter = mockParking;
