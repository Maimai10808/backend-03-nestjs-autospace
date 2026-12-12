import { BadRequestException } from "@nestjs/common";
import type { QuoteDraft } from "./booking.input";

const valetFeePerLegCents = 700;

export function priceFor(rate: number, input: QuoteDraft) {
  const ms = BigInt(input.endsAt.getTime() - input.startsAt.getTime());
  const hour = 3_600_000n;
  const parking = (BigInt(rate) * ms + hour - 1n) / hour;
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
