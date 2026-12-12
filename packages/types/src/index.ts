export type Role = "customer" | "manager" | "valet" | "admin";
export type Actor = {
  id: string;
  name: string;
  role: Role;
  companyId?: string;
};

export const VEHICLE_TYPES = ["CAR", "HEAVY", "BIKE", "BICYCLE"] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];
export const VEHICLE_LABELS = {
  CAR: "Car",
  HEAVY: "Heavy vehicle",
  BIKE: "Motorcycle",
  BICYCLE: "Bicycle",
} satisfies Record<VehicleType, string>;

export type Company = { id: string; name: string };

export type Slot = {
  id: string;
  type: VehicleType;
  hourlyRateCents: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
};

export type Garage = {
  id: string;
  companyId: string;
  name: string;
  description: string;
  address: string;
  zone: string;
  latitude: number;
  longitude: number;
  verified: boolean;
  slots: Slot[];
};

export type GarageSearch = {
  startsAt: string;
  endsAt: string;
  type?: VehicleType;
  zone?: string;
  maxHourlyRateCents?: number;
  bounds?: { north: number; south: number; east: number; west: number };
};

export type GarageResult = Omit<Garage, "companyId" | "slots"> & {
  availability: { type: VehicleType; count: number; hourlyRateCents: number }[];
};

export type BookingInput = {
  garageId: string;
  startsAt: string;
  endsAt: string;
  type: VehicleType;
  vehiclePlate: string;
  phone: string;
  pickupLocation?: string;
  dropoffLocation?: string;
};

export type Quote = {
  parkingCents: number;
  pickupCents: number;
  dropoffCents: number;
  totalCents: number;
  currency: "USD";
};

export type Checkout = {
  id: string;
  input: BookingInput;
  quote: Quote;
  garageName: string;
  status: "PENDING" | "FAILED" | "CANCELLED" | "CONFIRMED";
  bookingId?: string;
};

export type BookingStatus =
  | "BOOKED"
  | "VALET_ASSIGNED_FOR_CHECK_IN"
  | "VALET_PICKED_UP"
  | "CHECKED_IN"
  | "VALET_ASSIGNED_FOR_CHECK_OUT"
  | "CHECKED_OUT"
  | "VALET_RETURNED";

export type TimelineEvent = {
  id: string;
  status: BookingStatus;
  at: string;
  actorName: string;
};

export type Booking = {
  id: string;
  garageId: string;
  garageName: string;
  companyId: string;
  customerId: string;
  customerName: string;
  slotId: string;
  type: VehicleType;
  vehiclePlate: string;
  phone: string;
  startsAt: string;
  endsAt: string;
  status: BookingStatus;
  quote: Quote;
  timeline: TimelineEvent[];
  pickupLocation?: string;
  dropoffLocation?: string;
  handoffCode?: string;
};

export type ValetTask = {
  bookingId: string;
  leg: "pickup" | "return";
  garageName: string;
  scheduledAt: string;
  location: string;
  status: "AVAILABLE" | "ASSIGNED" | "COMPLETED";
  bookingStatus: BookingStatus;
  assignedToMe: boolean;
  handoffCode?: string;
};

export type SlotBatch = {
  type: VehicleType;
  count: number;
  hourlyRateCents: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
};

export type GarageInput = {
  name: string;
  description: string;
  address: string;
  zone: string;
  latitude: number;
  longitude: number;
  slots: SlotBatch[];
};

export type ParkingErrorCode =
  | "UNAVAILABLE"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "INVALID_TRANSITION";
