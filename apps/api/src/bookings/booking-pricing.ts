import { BadRequestException } from "@nestjs/common";
import type { QuoteDraft } from "./booking.input";

const valetFeePerLegCents = 700;

function parkingCost(
  rate: number,
  input: Pick<QuoteDraft, "startsAt" | "endsAt">,
) {
  const ms = BigInt(input.endsAt.getTime() - input.startsAt.getTime());
  const hour = 3_600_000n;
  return (BigInt(rate) * ms + hour - 1n) / hour;
}

// 旧订单只存成交时价和总价。按原有固定每程等价规则分摊已收取的代泊费。
export function receiptPrice(
  rate: number,
  totalCents: number,
  window: Pick<QuoteDraft, "startsAt" | "endsAt">,
  pickup: boolean,
  dropoff: boolean,
) {
  const parkingCents = Number(parkingCost(rate, window));
  const service = totalCents - parkingCents;
  const pickupCents = pickup
    ? dropoff
      ? Math.floor(service / 2)
      : service
    : 0;
  return {
    hourlyRateCents: rate,
    parkingCents,
    pickupCents,
    dropoffCents: service - pickupCents,
    totalCents,
    currency: "USD" as const,
  };
}

export function priceFor(rate: number, input: QuoteDraft) {
  const parking = parkingCost(rate, input);
  const pickupCents = input.pickupLocation ? valetFeePerLegCents : 0;
  const dropoffCents = input.dropoffLocation ? valetFeePerLegCents : 0;
  const total = parking + BigInt(pickupCents + dropoffCents);
  if (total > 2_147_483_647n) {
    throw new BadRequestException("Choose a shorter parking time.");
  }
  return {
    hourlyRateCents: rate,
    parkingCents: Number(parking),
    pickupCents,
    dropoffCents,
    totalCents: Number(total),
    currency: "USD" as const,
  };
}

export function checkoutDeadline(startsAt: Date) {
  const expiresAt = new Date(
    Math.floor((Date.now() + 45 * 60_000) / 1000) * 1000,
  );
  if (startsAt <= expiresAt) {
    throw new BadRequestException(
      "Choose a start time after the 45-minute checkout window.",
    );
  }
  return expiresAt;
}

export function checkCheckoutAmount(cents: number) {
  if (cents < 50 || cents > 99_999_999) {
    throw new BadRequestException(
      "Checkout requires between 50 and 99,999,999 USD cents.",
    );
  }
}
