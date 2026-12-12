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
import { nestMode } from "./mode";
import { nestOperations } from "./nest-operations";
import { nestCustomer } from "./nest-customer";

export type Page<T> = { total: number; items: T[] };
export type ManagerBooking = Pick<
  Booking,
  | "id"
  | "garageName"
  | "customerName"
  | "vehiclePlate"
  | "type"
  | "startsAt"
  | "endsAt"
  | "status"
  | "timeline"
> & { hasPickup: boolean; hasDropoff: boolean };
export type AdminGarage = Pick<Garage, "id" | "name" | "verified"> & {
  companyName?: string;
  slotCount: number;
  address?: string;
  zone?: string;
  description?: string;
};
export type PublicGarage = GarageResult & {
  supportedTypes: Garage["slots"][number]["type"][];
};
export type CustomerBooking = Pick<
  Booking,
  | "id"
  | "garageName"
  | "vehiclePlate"
  | "type"
  | "startsAt"
  | "endsAt"
  | "status"
> & { totalCents: number };
export type Receipt = Omit<
  Booking,
  "phone" | "customerName" | "customerId" | "companyId" | "slotId"
>;
export type CheckoutView = Omit<Checkout, "input"> & {
  input: Omit<BookingInput, "phone"> & { phone?: string };
  url?: string;
};
export type Confirmation = { requestId: string; expectedTotalCents: number };

export interface ParkingAdapter {
  listGarageAreas(): Promise<string[]>;
  searchGarages(query: GarageSearch): Promise<GarageResult[]>;
  getGarage(
    id: string,
    window: Pick<GarageSearch, "startsAt" | "endsAt">,
  ): Promise<PublicGarage>;
  quote(actor: Actor, input: BookingInput): Promise<Quote>;
  startCheckout(
    actor: Actor,
    input: BookingInput,
    confirmation?: Confirmation,
  ): Promise<Pick<Checkout, "id" | "bookingId">>;
  getCheckout(actor: Actor, id: string): Promise<CheckoutView>;
  completeCheckout(
    actor: Actor,
    id: string,
    outcome: "success" | "failure" | "cancel",
  ): Promise<CheckoutView>;
  listMyBookings(
    actor: Actor,
    skip?: number,
    take?: number,
  ): Promise<Page<CustomerBooking>>;
  getBooking(actor: Actor, id: string): Promise<Receipt>;
  getCompany(actor: Actor): Promise<Company | null>;
  createCompany(actor: Actor, name: string): Promise<Company>;
  listCompanyGarages(actor: Actor): Promise<Garage[]>;
  getCompanyGarage(actor: Actor, id: string): Promise<Garage | null>;
  createGarage(actor: Actor, input: GarageInput): Promise<Garage>;
  addSlots(actor: Actor, garageId: string, batch: SlotBatch): Promise<Garage>;
  listCompanyBookings(
    actor: Actor,
    garageId?: string,
    skip?: number,
    take?: number,
  ): Promise<Page<ManagerBooking>>;
  recordVisit(
    actor: Actor,
    id: string,
    action: "check-in" | "check-out",
  ): Promise<{ id: string }>;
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
  listAdminGarages(
    actor: Actor,
    verified: boolean,
    skip?: number,
    take?: number,
  ): Promise<Page<AdminGarage>>;
  getAdminGarage?(
    actor: Actor,
    id: string,
  ): Promise<
    Garage & {
      reviews: { adminName: string; verified: boolean; reviewedAt: string }[];
    }
  >;
  setGarageVerified(
    actor: Actor,
    id: string,
    verified: boolean,
  ): Promise<{ id: string }>;
}

export const parking: ParkingAdapter = nestMode
  ? { ...nestCustomer, ...nestOperations }
  : mockParking;
