import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { CurrentUser } from "../auth/current-user.model";
import type { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { BookingProgress, VisitAction } from "./visit.model";

const rules = {
  CHECK_IN: { from: "BOOKED", to: "CHECKED_IN", step: 2 },
  CHECK_OUT: { from: "CHECKED_IN", to: "CHECKED_OUT", step: 3 },
} as const;

function scope(user: CurrentUser, id: string): Prisma.BookingWhereInput {
  if (user.role === "customer") return { id, customerId: user.id };
  if (user.role !== "manager") throw new ForbiddenException();
  return {
    id,
    // 第五课用于搜索的占位记录没有顾客，不能当作真实预约办理入场。
    customerId: { not: null },
    slot: {
      garage: { company: { memberships: { some: { userId: user.id } } } },
    },
  };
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
    const where = scope(user, id);
    const rule = rules[action];

    return this.prisma.$transaction(
      async (tx) => {
        // 让数据库在写入时同时判断归属、旧状态和前一步记录。
        const { count } = await tx.booking.updateMany({
          where: {
            ...where,
            status: rule.from,
            timeline: { some: { step: rule.step - 1, status: rule.from } },
          },
          data: { status: rule.to },
        });

        if (count === 0) {
          const visible = await tx.booking.findFirst({
            where,
            select: { id: true },
          });
          if (!visible) throw new NotFoundException("Booking not found.");
          throw new ConflictException("Invalid booking transition.");
        }

        await tx.bookingTimelineEvent.create({
          data: {
            bookingId: id,
            status: rule.to,
            step: rule.step,
            actorId: user.id,
          },
        });
        return this.read(tx, where);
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
