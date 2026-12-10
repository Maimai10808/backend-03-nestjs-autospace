import "server-only";

import type {
  Actor,
  Booking,
  Checkout,
  Company,
  Garage,
  Slot,
  ValetTask,
} from "@autospace/types";

export const DEMO_ACTORS: readonly Actor[] = [
  { id: "customer-maya", name: "Maya Chen", role: "customer" },
  { id: "customer-noah", name: "Noah Williams", role: "customer" },
  {
    id: "manager-aria",
    name: "Aria Patel",
    role: "manager",
    companyId: "co-harbor",
  },
  {
    id: "manager-drew",
    name: "Drew Wilson",
    role: "manager",
    companyId: "co-civic",
  },
  { id: "manager-new", name: "Nina Park", role: "manager" },
  {
    id: "valet-jules",
    name: "Jules Rivera",
    role: "valet",
    companyId: "co-harbor",
  },
  {
    id: "valet-jamie",
    name: "Jamie Torres",
    role: "valet",
    companyId: "co-harbor",
  },
  { id: "valet-sam", name: "Sam Reed", role: "valet", companyId: "co-civic" },
  { id: "admin-mina", name: "Mina Ito", role: "admin" },
];

const companies: Company[] = [
  { id: "co-harbor", name: "Harbor Parking Co." },
  { id: "co-civic", name: "Civic Garage Group" },
];

const garageSpecs = [
  {
    id: "harbor-point",
    companyId: "co-harbor",
    name: "Harbor Point Garage",
    description: "Covered parking near the Ferry Building and the waterfront.",
    address: "80 Mission Street, San Francisco",
    zone: "Waterfront",
    latitude: 37.7919,
    longitude: -122.3937,
    verified: true,
    slots: [
      { type: "CAR", hourlyRateCents: 1100, heightCm: 205 },
      { type: "BIKE", hourlyRateCents: 450, lengthCm: 240 },
      { type: "BICYCLE", hourlyRateCents: 200 },
    ],
  },
  {
    id: "union-square",
    companyId: "co-harbor",
    name: "Union Square Garage",
    description:
      "Central garage for shopping and theater, with an extended-height bay.",
    address: "333 Post Street, San Francisco",
    zone: "Downtown",
    latitude: 37.7879,
    longitude: -122.4084,
    verified: true,
    slots: [
      { type: "CAR", hourlyRateCents: 1400, heightCm: 205 },
      { type: "CAR", hourlyRateCents: 1400, heightCm: 210 },
      { type: "HEAVY", hourlyRateCents: 1900, heightCm: 290 },
      { type: "BIKE", hourlyRateCents: 550 },
    ],
  },
  {
    id: "market-hall",
    companyId: "co-civic",
    name: "Market Hall Parking",
    description: "Easy access to Market Street and the Mission District.",
    address: "1480 Market Street, San Francisco",
    zone: "Market District",
    latitude: 37.7753,
    longitude: -122.4184,
    verified: true,
    slots: [
      { type: "CAR", hourlyRateCents: 850, heightCm: 200 },
      { type: "CAR", hourlyRateCents: 1050, heightCm: 220 },
      { type: "BIKE", hourlyRateCents: 380 },
      { type: "BICYCLE", hourlyRateCents: 150 },
    ],
  },
  {
    id: "civic-annex",
    companyId: "co-civic",
    name: "Civic Annex Garage",
    description: "A new Market District lot awaiting platform review.",
    address: "60 11th Street, San Francisco",
    zone: "Market District",
    latitude: 37.775,
    longitude: -122.4158,
    verified: false,
    slots: [{ type: "CAR", hourlyRateCents: 750 }],
  },
] satisfies (Omit<Garage, "slots"> & { slots: Omit<Slot, "id">[] })[];

type Assignment = { valetId: string; completed: boolean };
export type StoredBooking = {
  booking: Booking;
  assignments: Partial<Record<ValetTask["leg"], Assignment>>;
};
export type StoredCheckout = {
  checkout: Checkout;
  customerId: string;
  fingerprint: string;
};

export type ParkingState = {
  actors: Actor[];
  companies: Company[];
  garages: Garage[];
  bookings: StoredBooking[];
  checkouts: StoredCheckout[];
};

export function createSeedState(): ParkingState {
  const garages: Garage[] = garageSpecs.map((garage) => ({
    ...garage,
    slots: garage.slots.map((slot, index) => ({
      ...slot,
      id: garage.id + "-" + (index + 1),
    })),
  }));

  return {
    actors: structuredClone([...DEMO_ACTORS]),
    companies: structuredClone(companies),
    garages,
    bookings: [],
    checkouts: [],
  };
}
