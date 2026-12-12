import { randomUUID } from "node:crypto";
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { BookingStatus, Prisma } from "../generated/prisma/client";
import { withoutOverlappingBookings } from "../parking/availability";
import { PrismaService } from "../prisma/prisma.service";
import {
  priceFor,
  checkoutDeadline,
  checkCheckoutAmount,
} from "./booking-pricing";
import type { BookingDraft, QuoteDraft } from "./booking.input";
import type { BookingView } from "./booking.model";

const allocationAttempts = 3;

@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService) {}

  quote(input: QuoteDraft, checkout: boolean) {
    return this.prisma.$transaction(
      async (tx) => {
        const garage = await tx.garage.findFirst({
          where: { id: input.garageId, verified: true },
          select: { id: true },
        });
        if (!garage) throw new NotFoundException("Garage not found.");
        if (checkout) checkoutDeadline(input.startsAt);
        const slot = await this.getFreeSlot(tx, input);
        if (!slot)
          throw new ConflictException(
            "No matching parking spaces remain for this time.",
          );
        const result = priceFor(slot.hourlyRateCents, input);
        if (checkout) checkCheckoutAmount(result.totalCents);
        return result;
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async createForCustomer(
    customerId: string,
    input: BookingDraft,
  ): Promise<BookingView> {
    return this.allocate(
      customerId,
      input,
      BookingStatus.BOOKED,
      async (tx, booking) => {
        await tx.bookingTimelineEvent.create({
          data: { bookingId: booking.id, status: BookingStatus.BOOKED },
        });
        return booking;
      },
    );
  }

  async allocate<T>(
    customerId: string,
    input: BookingDraft,
    status: "BOOKED" | "PENDING_PAYMENT",
    afterAllocation: (
      tx: Prisma.TransactionClient,
      booking: BookingView,
    ) => Promise<T>,
  ): Promise<T> {
    const { garageId, type, startsAt, endsAt, vehiclePlate, phone } = input;

    const tasks: Pick<Prisma.ValetTaskCreateManyInput, "leg" | "location">[] =
      [];
    if (input.pickupLocation)
      tasks.push({ leg: "PICKUP", location: input.pickupLocation });
    if (input.dropoffLocation)
      tasks.push({ leg: "RETURN", location: input.dropoffLocation });

    for (let attempt = 0; attempt < allocationAttempts; attempt += 1) {
      const booking = await this.prisma.$transaction(
        async (tx) => {
          // 与撤销审核互斥。多个预约可以共享读锁，车位冲突由排斥约束处理。
          const [garage] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM garages
            WHERE id = ${garageId}::uuid AND verified = TRUE
            FOR SHARE
          `;
          if (!garage) throw new NotFoundException("Garage not found.");

          const slot = await this.getFreeSlot(tx, input);
          if (!slot)
            throw new ConflictException(
              "No matching parking spaces remain for this time.",
            );

          const { id: slotId, hourlyRateCents } = slot;
          const { totalCents } = priceFor(hourlyRateCents, input);
          // 客户端只能拒绝变价，成交额始终由当前车位和服务端计价规则决定。
          if (
            input.expectedTotalCents != null &&
            totalCents !== input.expectedTotalCents
          ) {
            throw new ConflictException(
              "The rate changed. Review the new quote before booking.",
            );
          }
          const [created] = await tx.$queryRaw<{ id: string }[]>`
            INSERT INTO "bookings" (
              "id", "slot_id", "customer_id", "starts_at", "ends_at",
              "vehicle_plate", "phone", "hourly_rate_cents", "total_cents", "status"
            ) VALUES (
              ${randomUUID()}::uuid, ${slotId}::uuid, ${customerId}::uuid,
              ${startsAt}::timestamptz, ${endsAt}::timestamptz,
              ${vehiclePlate}, ${phone}, ${hourlyRateCents}, ${totalCents}, ${status}::"BookingStatus"
            )
            ON CONFLICT ON CONSTRAINT "bookings_slot_no_overlap" DO NOTHING
            RETURNING "id"
          `;
          if (!created) return null;

          // 与车位分配、Checkout 或 BOOKED 事件同一事务。未付款的任务暂不可领。
          if (tasks.length) {
            await tx.valetTask.createMany({
              data: tasks.map((task) => ({ ...task, bookingId: created.id })),
            });
          }

          return afterAllocation(tx, {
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
            status,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );

      if (booking !== null) return booking;
    }

    throw new ConflictException("Parking availability changed. Try again.");
  }

  private getFreeSlot(
    tx: Prisma.TransactionClient,
    { garageId, type, startsAt, endsAt }: QuoteDraft,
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
