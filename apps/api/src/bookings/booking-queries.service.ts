import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { companyBookings } from "./booking-flow";
import type { BookingCard, BookingPage } from "./booking-queries.model";

@Injectable()
export class BookingQueriesService {
  constructor(private readonly prisma: PrismaService) {}

  mine(customerId: string, skip: number, take: number) {
    return this.page({ customerId }, skip, take);
  }

  company(
    managerId: string,
    skip: number,
    take: number,
    garageId?: string | null,
  ) {
    const scope = companyBookings(managerId);
    if (garageId == null) return this.page(scope, skip, take);
    // 两个条件都经过 slot，使用 AND 保留公司归属约束。
    return this.page({ AND: [scope, { slot: { garageId } }] }, skip, take, {
      id: garageId,
      company: { memberships: { some: { userId: managerId } } },
    });
  }

  private page(
    scope: Prisma.BookingWhereInput,
    skip: number,
    take: number,
    garageScope?: Prisma.GarageWhereInput,
  ): Promise<BookingPage> {
    if (
      !Number.isInteger(skip) ||
      skip < 0 ||
      !Number.isInteger(take) ||
      take < 1 ||
      take > 50
    )
      throw new BadRequestException("Use skip >= 0 and take between 1 and 50.");

    const where: Prisma.BookingWhereInput = {
      AND: [scope, { status: { notIn: ["PENDING_PAYMENT", "EXPIRED"] } }],
    };

    return this.prisma.$transaction(
      async (tx) => {
        if (garageScope) {
          const garage = await tx.garage.findFirst({
            where: garageScope,
            select: { id: true },
          });
          if (!garage) throw new NotFoundException("Garage not found.");
        }
        const total = await tx.booking.count({ where });
        if (skip >= total) return { total, items: [] };

        const rows = await tx.booking.findMany({
          where,
          skip,
          take,
          orderBy: [{ startsAt: "desc" }, { id: "desc" }],
          select: {
            id: true,
            startsAt: true,
            endsAt: true,
            status: true,
            hourlyRateCents: true,
            totalCents: true,
            vehiclePlate: true,
            customer: { select: { name: true } },
            slot: {
              select: {
                garageId: true,
                type: true,
                garage: { select: { name: true } },
              },
            },
          },
        });

        const cards = new Map<string, BookingCard>();
        for (const {
          slot,
          customer,
          vehiclePlate,
          hourlyRateCents,
          totalCents,
          ...row
        } of rows) {
          if (
            !customer ||
            vehiclePlate == null ||
            hourlyRateCents == null ||
            totalCents == null
          )
            throw new InternalServerErrorException("Incomplete reservation.");
          cards.set(row.id, {
            ...row,
            ...slot,
            customerName: customer.name,
            vehiclePlate,
            hourlyRateCents,
            totalCents,
            hasPickup: false,
            hasDropoff: false,
            events: [],
          });
        }

        // 只加载当前授权页的关联，整页各查一次。
        const filter = { bookingId: { in: [...cards.keys()] } };
        const legs = await tx.valetTask.findMany({
          where: filter,
          select: { bookingId: true, leg: true },
        });
        for (const { bookingId, leg } of legs) {
          const card = cards.get(bookingId)!;
          if (leg === "PICKUP") card.hasPickup = true;
          else card.hasDropoff = true;
        }
        const events = await tx.bookingTimelineEvent.findMany({
          where: filter,
          orderBy: [{ bookingId: "asc" }, { step: "asc" }],
          select: {
            bookingId: true,
            id: true,
            status: true,
            step: true,
            occurredAt: true,
            actor: { select: { name: true } },
          },
        });
        for (const { bookingId, actor, ...event } of events) {
          cards
            .get(bookingId)!
            .events.push({ ...event, actorName: actor?.name ?? null });
        }
        return { total, items: [...cards.values()] };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
}
