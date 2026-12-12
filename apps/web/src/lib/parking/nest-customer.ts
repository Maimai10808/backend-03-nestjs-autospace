import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  Actor,
  BookingStatus,
  GarageResult,
  Quote,
  TimelineEvent,
} from "@autospace/types";
import type {
  CheckoutView,
  CustomerBooking,
  Page,
  ParkingAdapter,
  PublicGarage,
  Receipt,
} from "./adapter";
import { ParkingError } from "./errors";
import { gql, request } from "./http";
import { checkoutMode } from "./mode";

type CustomerOperations = Pick<
  ParkingAdapter,
  | "listGarageAreas"
  | "searchGarages"
  | "getGarage"
  | "quote"
  | "startCheckout"
  | "getCheckout"
  | "completeCheckout"
  | "listMyBookings"
  | "getBooking"
>;
type Status = BookingStatus | "PENDING_PAYMENT" | "EXPIRED";
type Session = {
  id: string;
  bookingId: string;
  totalCents: number;
  sessionId: string | null;
  url: string | null;
  status: Status;
};
type Detail = Omit<
  Receipt,
  "status" | "timeline" | "pickupLocation" | "dropoffLocation"
> & {
  status: Status;
  pickupLocation: string | null;
  dropoffLocation: string | null;
  timeline: (Omit<TimelineEvent, "actorName"> & { actorName: string | null })[];
};
const garageFields =
  "id name description zone address latitude longitude verified availability {type count hourlyRateCents}";
const quoteFields = "parkingCents pickupCents dropoffCents totalCents currency";
function requireId(id: string) {
  if (!z.uuid().safeParse(id).success)
    throw new ParkingError("NOT_FOUND", "Record not found.");
  return id;
}
async function detail(id: string) {
  const { myBooking } = await gql<{ myBooking: Detail }>(
    `query Receipt($id:ID!){
    myBooking(id:$id){id garageId garageName type status vehiclePlate startsAt endsAt
      pickupLocation dropoffLocation quote{${quoteFields}} timeline{id status at:occurredAt actorName}
    }
  }`,
    { id: requireId(id) },
  );
  return myBooking;
}

function session(id: string) {
  return request<Session>("/stripe/checkouts/" + requireId(id));
}
async function getCheckout(_actor: Actor, id: string): Promise<CheckoutView> {
  const payment = await session(id);
  const receipt = await detail(payment.bookingId);
  const {
    garageId,
    garageName,
    type,
    vehiclePlate,
    startsAt,
    endsAt,
    quote,
    status,
  } = receipt;
  const url = payment.url ? URL.parse(payment.url) : null;
  return {
    id,
    garageName,
    quote,
    input: { garageId, type, vehiclePlate, startsAt, endsAt },
    status:
      status === "EXPIRED"
        ? "CANCELLED"
        : status === "PENDING_PAYMENT"
          ? "PENDING"
          : "CONFIRMED",
    bookingId:
      status === "EXPIRED" || status === "PENDING_PAYMENT"
        ? undefined
        : receipt.id,
    url:
      checkoutMode === "test" && url?.origin === "https://checkout.stripe.com"
        ? url.href
        : undefined,
  };
}

// 仅在显式本地 mock 模式下，使用 Nest 查回的本人 Session 构造签名事件。
// 不接收浏览器提供的金额、Session 或顾客 ID。生产 API 禁止 mock。
async function simulate(id: string, paid: boolean) {
  const secret = process.env.AUTOSPACE_MOCK_WEBHOOK_SECRET;
  if (checkoutMode !== "mock" || !secret?.startsWith("whsec_"))
    throw new ParkingError(
      "FORBIDDEN",
      "Local payment simulation is disabled.",
    );
  const checkout = await session(id);
  if (checkout.status !== "PENDING_PAYMENT") return;
  if (!checkout.sessionId?.startsWith("cs_test_mock_"))
    throw new ParkingError("FORBIDDEN", "Not a simulated checkout.");
  const event = {
    id: "evt_" + randomUUID(),
    object: "event",
    livemode: false,
    type: paid ? "checkout.session.completed" : "checkout.session.expired",
    data: {
      object: {
        id: checkout.sessionId,
        object: "checkout.session",
        mode: "payment",
        livemode: false,
        status: paid ? "complete" : "expired",
        payment_status: paid ? "paid" : "unpaid",
        currency: "usd",
        amount_total: checkout.totalCents,
        client_reference_id: checkout.id,
        metadata: { checkoutId: checkout.id },
      },
    },
  };
  const timestamp = Math.floor(Date.now() / 1000);
  const mac = createHmac("sha256", secret)
    .update(timestamp + "." + JSON.stringify(event))
    .digest("hex");
  await request("/stripe/webhook", {
    authenticated: false,
    body: event,
    signature: "t=" + timestamp + ",v1=" + mac,
  });
}

export const nestCustomer: CustomerOperations = {
  async listGarageAreas() {
    return (
      await gql<{ garageAreas: string[] }>(
        "query Areas {garageAreas}",
        {},
        false,
      )
    ).garageAreas;
  },
  async searchGarages(input) {
    return (
      await gql<{ searchGarages: GarageResult[] }>(
        `query Search($input:GarageSearchInput!){
     searchGarages(input:$input){${garageFields}}
   }`,
        { input },
        false,
      )
    ).searchGarages;
  },
  async getGarage(id, { startsAt, endsAt }) {
    return (
      await gql<{ publicGarage: PublicGarage }>(
        `query Details($id:ID!,$startsAt:String!,$endsAt:String!){
     publicGarage(id:$id,startsAt:$startsAt,endsAt:$endsAt){${garageFields} supportedTypes}
   }`,
        { id: requireId(id), startsAt, endsAt },
        false,
      )
    ).publicGarage;
  },
  async quote(
    _actor,
    { garageId, type, startsAt, endsAt, pickupLocation, dropoffLocation },
  ) {
    const input = {
      garageId,
      type,
      startsAt,
      endsAt,
      pickupLocation,
      dropoffLocation,
    };
    return (
      await gql<{ quoteBooking: Quote }>(
        `query Quote($input:QuoteInput!){quoteBooking(input:$input){${quoteFields}}}`,
        { input },
      )
    ).quoteBooking;
  },
  async startCheckout(_actor, input, confirmation) {
    if (!confirmation)
      throw new ParkingError("VALIDATION", "Review the quote before booking.");
    const { requestId, expectedTotalCents } = confirmation;
    if (checkoutMode === "off") {
      const { createBooking } = await gql<{ createBooking: { id: string } }>(
        "mutation Reserve($input:CreateBookingInput!){createBooking(input:$input){id}}",
        { input: { ...input, expectedTotalCents } },
      );
      return { id: createBooking.id, bookingId: createBooking.id };
    }
    const payment = await request<Session>("/stripe/checkouts", {
      body: { ...input, expectedTotalCents, requestId },
    });
    return { id: payment.id };
  },
  getCheckout,
  async completeCheckout(actor, id, outcome) {
    await simulate(id, outcome === "success");
    return getCheckout(actor, id);
  },
  async listMyBookings(_actor, skip = 0, take = 20) {
    return (
      await gql<{ myBookings: Page<CustomerBooking> }>(
        `query Mine($skip:Int!,$take:Int!){
    myBookings(skip:$skip,take:$take){total items{id garageName vehiclePlate type startsAt endsAt status totalCents}}
  }`,
        { skip, take },
      )
    ).myBookings;
  },
  async getBooking(_actor, id) {
    const row = await detail(id);
    const { status } = row;
    if (status === "PENDING_PAYMENT" || status === "EXPIRED")
      throw new ParkingError("NOT_FOUND", "Booking not confirmed.");
    const leg =
      status === "VALET_ASSIGNED_FOR_CHECK_IN"
        ? "PICKUP"
        : status === "CHECKED_OUT" && row.dropoffLocation
          ? "RETURN"
          : null;
    const handoffCode = leg
      ? (
          await gql<{ handoffCode: string }>(
            "query Handoff($id:ID!,$leg:ValetLeg!){handoffCode(bookingId:$id,leg:$leg)}",
            { id, leg },
          )
        ).handoffCode
      : undefined;
    return {
      ...row,
      status,
      pickupLocation: row.pickupLocation ?? undefined,
      dropoffLocation: row.dropoffLocation ?? undefined,
      handoffCode,
      timeline: row.timeline.map((event) => ({
        ...event,
        actorName: event.actorName ?? "System",
      })),
    };
  },
};
