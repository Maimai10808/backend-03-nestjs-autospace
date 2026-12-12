import { ConflictException, NotFoundException } from "@nestjs/common";
import type {
  BookingStatus,
  Prisma,
  ValetLeg,
} from "../generated/prisma/client";

export const valetRules = {
  PICKUP: {
    open: "BOOKED",
    assigned: "VALET_ASSIGNED_FOR_CHECK_IN",
    ready: "VALET_ASSIGNED_FOR_CHECK_IN",
    done: "VALET_PICKED_UP",
  },
  RETURN: {
    open: "CHECKED_IN",
    assigned: "VALET_ASSIGNED_FOR_CHECK_OUT",
    ready: "CHECKED_OUT",
    done: "VALET_RETURNED",
  },
} as const;

export function companyBookings(userId: string): Prisma.BookingWhereInput {
  return {
    customerId: { not: null },
    slot: { garage: { company: { memberships: { some: { userId } } } } },
  };
}

// 下单时已确定需要哪几程。当前是否有人领取不影响路线。
function route(tasks: { leg: ValetLeg }[]) {
  const { PICKUP, RETURN } = valetRules;
  const steps: BookingStatus[] = ["BOOKED"];
  if (tasks.some((task) => task.leg === "PICKUP")) {
    steps.push(PICKUP.assigned, PICKUP.done);
  }
  steps.push("CHECKED_IN");
  if (tasks.some((task) => task.leg === "RETURN")) {
    steps.push(RETURN.assigned, "CHECKED_OUT", RETURN.done);
  } else {
    steps.push("CHECKED_OUT");
  }
  return steps;
}

// 经理和代泊员共用同一条规则。必须使用调用方的事务客户端。
export async function advance(
  tx: Prisma.TransactionClient,
  userId: string,
  id: string,
  next: BookingStatus,
) {
  const where = { ...companyBookings(userId), id };
  const booking = await tx.booking.findFirst({
    where,
    select: {
      status: true,
      valetTasks: { select: { leg: true } },
      timeline: {
        orderBy: { step: "asc" },
        select: { step: true, status: true },
      },
    },
  });
  if (!booking) throw new NotFoundException("Booking not found.");
  const { timeline, status, valetTasks } = booking;
  const steps = route(valetTasks);
  if (
    timeline.at(-1)?.status !== status ||
    timeline.some((e, i) => e.step !== i + 1 || e.status !== steps[i]) ||
    steps[timeline.length] !== next
  ) {
    throw new ConflictException("Invalid booking transition.");
  }

  // 只允许从刚才看到的状态前进一步。竞争失败就回滚调用方的任务写入。
  const { count } = await tx.booking.updateMany({
    where: { ...where, status },
    data: { status: next },
  });
  if (count !== 1) throw new ConflictException("Booking already moved.");
  await tx.bookingTimelineEvent.create({
    data: {
      bookingId: id,
      step: timeline.length + 1,
      status: next,
      actorId: userId,
    },
  });
}
