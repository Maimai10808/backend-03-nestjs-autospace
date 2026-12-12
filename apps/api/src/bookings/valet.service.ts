import { createHmac, timingSafeEqual } from "node:crypto";
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Prisma, ValetLeg } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { advance, companyBookings, valetRules } from "./booking-flow";
import { TaskStatus, type ValetTaskView } from "./valet.model";

type Command = { kind: "claim" } | { kind: "complete"; code: string };
const select = {
  bookingId: true,
  leg: true,
  location: true,
  valetId: true,
  completedAt: true,
  booking: {
    select: {
      status: true,
      startsAt: true,
      endsAt: true,
      slot: { select: { garage: { select: { name: true } } } },
    },
  },
} satisfies Prisma.ValetTaskSelect;
type Task = Prisma.ValetTaskGetPayload<{ select: typeof select }>;

function view(task: Task, userId: string): ValetTaskView {
  const booking = task.booking;
  return {
    bookingId: task.bookingId,
    leg: task.leg,
    location: task.location,
    garageName: booking.slot.garage.name,
    bookingStatus: booking.status,
    scheduledAt: task.leg === "PICKUP" ? booking.startsAt : booking.endsAt,
    assignedToMe: task.valetId === userId,
    status: task.completedAt
      ? TaskStatus.COMPLETED
      : task.valetId
        ? TaskStatus.ASSIGNED
        : TaskStatus.AVAILABLE,
  };
}

@Injectable()
export class ValetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async list(userId: string) {
    const tasks = await this.prisma.$transaction(
      (tx) =>
        tx.valetTask.findMany({
          where: {
            booking: companyBookings(userId),
            OR: [
              { valetId: userId },
              {
                valetId: null,
                leg: "PICKUP",
                booking: { status: valetRules.PICKUP.open },
              },
              {
                valetId: null,
                leg: "RETURN",
                booking: { status: valetRules.RETURN.open },
              },
            ],
          },
          select,
        }),
      { isolationLevel: "RepeatableRead" },
    );
    return tasks
      .map((t) => view(t, userId))
      .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
  }

  // 用不同预约、不同程、不同领取人派生交接码，数据库不存明文。
  private code(task: Task): string {
    if (
      !task.valetId ||
      task.completedAt ||
      task.booking.status !== valetRules[task.leg].ready
    )
      throw new ConflictException("Handoff not ready.");
    const key = this.config.getOrThrow<string>("VALET_CODE_SECRET");
    const digest = createHmac("sha256", key)
      .update([task.bookingId, task.leg, task.valetId].join(":"))
      .digest();
    return String(100000 + (digest.readUInt32BE(0) % 900000));
  }

  async handoffCode(customerId: string, bookingId: string, leg: ValetLeg) {
    const task = await this.prisma.valetTask.findFirst({
      where: { bookingId, leg, booking: { customerId } },
      select,
    });
    if (!task) throw new NotFoundException("Task not found.");
    return this.code(task);
  }

  run(userId: string, bookingId: string, leg: ValetLeg, cmd: Command) {
    const rule = valetRules[leg];
    return this.prisma.$transaction(
      async (tx) => {
        const key = { bookingId, leg };
        const task = await tx.valetTask.findFirst({
          where: { ...key, booking: companyBookings(userId) },
          select,
        });
        if (!task) throw new NotFoundException("Task not found.");

        if (cmd.kind === "claim") {
          if (task.booking.status !== rule.open)
            throw new ConflictException("Task not available.");
          // 竞争的判定点是这次条件写入。之前查到空闲不等于已获得任务。
          const { count } = await tx.valetTask.updateMany({
            where: { ...key, valetId: null },
            data: { valetId: userId },
          });
          if (count !== 1) throw new ConflictException("Task already claimed.");
          await advance(tx, userId, bookingId, rule.assigned);
        } else {
          if (task.valetId !== userId)
            throw new ForbiddenException("Not your task.");
          const expected = this.code(task);
          if (
            !/^\d{6}$/.test(cmd.code) ||
            !timingSafeEqual(Buffer.from(cmd.code), Buffer.from(expected))
          )
            throw new ForbiddenException("Invalid handoff code.");
          const { count } = await tx.valetTask.updateMany({
            where: { ...key, valetId: userId, completedAt: null },
            data: { completedAt: new Date() },
          });
          if (count !== 1)
            throw new ConflictException("Task already completed.");
          await advance(tx, userId, bookingId, rule.done);
        }

        const saved = await tx.valetTask.findUniqueOrThrow({
          where: { bookingId_leg: key },
          select,
        });
        return view(saved, userId);
      },
      { isolationLevel: "ReadCommitted" },
    );
  }
}
