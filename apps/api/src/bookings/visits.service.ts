import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { CurrentUser } from "../auth/current-user.model";
import type { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { advance, companyBookings } from "./booking-flow";
import { BookingProgress, VisitAction } from "./visit.model";

function scope(user: CurrentUser, id: string): Prisma.BookingWhereInput {
  if (user.role === "customer") return { id, customerId: user.id };
  if (user.role !== "manager") throw new ForbiddenException();
  return { id, ...companyBookings(user.id) };
}

@Injectable()
export class VisitsService {
  constructor(private readonly prisma: PrismaService) {}

  progress(user: CurrentUser, id: string) {
    // Prisma 读取关联表可能发多条 SQL，让它们看到同一个快照。
    return this.prisma.$transaction((tx) => this.read(tx, scope(user, id)), {
      isolationLevel: "RepeatableRead",
    });
  }

  record(user: CurrentUser, id: string, action: VisitAction) {
    if (user.role !== "manager") throw new ForbiddenException();
    const next = action === VisitAction.CHECK_IN ? "CHECKED_IN" : "CHECKED_OUT";
    return this.prisma.$transaction(
      async (tx) => {
        await advance(tx, user.id, id, next);
        return this.read(tx, scope(user, id));
      },
      { isolationLevel: "ReadCommitted" },
    );
  }

  private async read(
    tx: Prisma.TransactionClient,
    where: Prisma.BookingWhereInput,
  ): Promise<BookingProgress> {
    const booking = await tx.booking.findFirst({
      where,
      select: {
        id: true,
        status: true,
        timeline: {
          orderBy: { step: "asc" },
          select: {
            id: true,
            step: true,
            status: true,
            occurredAt: true,
            actor: { select: { name: true } },
          },
        },
      },
    });
    if (!booking) throw new NotFoundException("Booking not found.");
    return {
      id: booking.id,
      status: booking.status,
      timeline: booking.timeline.map(({ actor, ...event }) => ({
        ...event,
        actorName: actor?.name ?? null,
      })),
    };
  }
}
