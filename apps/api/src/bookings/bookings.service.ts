import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { BookingStatus, Prisma } from "../generated/prisma/client";
import { withoutOverlappingBookings } from "../parking/availability";
import { PrismaService } from "../prisma/prisma.service";
import type { BookingDraft } from "./booking.input";
import type { BookingView } from "./booking.model";

const allocationAttempts = 3;
const millisecondsPerHour = 3_600_000n;
const maxTotalCents = 2_147_483_647n;

function priceInCents(hourlyRateCents: number, durationMs: number): number {
  const numerator = BigInt(hourlyRateCents) * BigInt(durationMs);
  const total = (numerator + millisecondsPerHour - 1n) / millisecondsPerHour;
  if (total > maxTotalCents) {
    throw new BadRequestException("Choose a shorter parking time.");
  }
  return Number(total);
}

@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService) {}

  async createForCustomer(
    customerId: string,
    input: BookingDraft,
  ): Promise<BookingView> {
    const { garageId, type, startsAt, endsAt, vehiclePlate, phone } = input;

    for (let attempt = 0; attempt < allocationAttempts; attempt += 1) {
      const booking = await this.prisma.$transaction(
        async (tx) => {
          const garage = await tx.garage.findUnique({
            where: { id: garageId },
            select: { id: true },
          });
          if (!garage) throw new NotFoundException("Garage not found.");

          const slot = await this.getFreeSlot(tx, input);
          if (!slot)
            throw new ConflictException(
              "No matching parking spaces remain for this time.",
            );

          const { id: slotId, hourlyRateCents } = slot;
          const totalCents = priceInCents(
            hourlyRateCents,
            endsAt.getTime() - startsAt.getTime(),
          );
          const [created] = await tx.$queryRaw<{ id: string }[]>`
            INSERT INTO "bookings" (
              "id", "slot_id", "customer_id", "starts_at", "ends_at",
              "vehicle_plate", "phone", "hourly_rate_cents", "total_cents"
            ) VALUES (
              ${randomUUID()}::uuid, ${slotId}::uuid, ${customerId}::uuid,
              ${startsAt}::timestamptz, ${endsAt}::timestamptz,
              ${vehiclePlate}, ${phone}, ${hourlyRateCents}, ${totalCents}
            )
            ON CONFLICT ON CONSTRAINT "bookings_slot_no_overlap" DO NOTHING
            RETURNING "id"
          `;
          if (!created) return null;

          await tx.bookingTimelineEvent.create({
            data: { bookingId: created.id, status: BookingStatus.BOOKED },
          });
          return {
            id: created.id,
            garageId,
            slotId,
            customerId,
            type,
            startsAt: startsAt.toISOString(),
            endsAt: endsAt.toISOString(),
            hourlyRateCents,
            totalCents,
            currency: "USD",
            status: BookingStatus.BOOKED,
          } satisfies BookingView;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );

      if (booking) return booking;
    }

    throw new ConflictException("Parking availability changed. Try again.");
  }

  private getFreeSlot(
    tx: Prisma.TransactionClient,
    { garageId, type, startsAt, endsAt }: BookingDraft,
  ) {
    return tx.slot.findFirst({
      where: {
        garageId,
        type,
        bookings: withoutOverlappingBookings({ startsAt, endsAt }),
      },
      orderBy: [{ hourlyRateCents: "asc" }, { id: "asc" }],
      select: { id: true, hourlyRateCents: true },
    });
  }
}
