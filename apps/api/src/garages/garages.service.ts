import {
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { GarageDraft, SlotBatch } from "./garage.input";
import type { GarageView } from "./garage.model";

export const garageSelect = {
  id: true,
  companyId: true,
  name: true,
  description: true,
  verified: true,
  address: {
    select: { address: true, zone: true, latitude: true, longitude: true },
  },
  slots: {
    orderBy: { id: "asc" },
    select: {
      id: true,
      type: true,
      hourlyRateCents: true,
      lengthCm: true,
      widthCm: true,
      heightCm: true,
    },
  },
} satisfies Prisma.GarageSelect;

type GarageRecord = Prisma.GarageGetPayload<{ select: typeof garageSelect }>;

export function toGarageView({ address, ...garage }: GarageRecord): GarageView {
  if (!address)
    throw new InternalServerErrorException("Garage address is missing.");
  return { ...garage, ...address };
}

function managerGarageScope(managerId: string): Prisma.GarageWhereInput {
  return { company: { memberships: { some: { userId: managerId } } } };
}

function slotRows(
  garageId: string,
  { count, ...fields }: SlotBatch,
): Prisma.SlotCreateManyInput[] {
  return Array.from({ length: count }, () => ({ garageId, ...fields }));
}

@Injectable()
export class GaragesService {
  constructor(private readonly prisma: PrismaService) {}

  async createForManager(
    managerId: string,
    input: GarageDraft,
  ): Promise<GarageView> {
    const { name, description, slots, ...address } = input;
    return this.prisma.$transaction(async (tx) => {
      const membership = await tx.companyMembership.findUnique({
        where: { userId: managerId },
        select: { companyId: true },
      });
      if (!membership)
        throw new ForbiddenException("Create a company before adding garages.");

      const garage = await tx.garage.create({
        data: {
          name,
          description,
          companyId: membership.companyId,
          address: { create: address },
        },
        select: { id: true },
      });
      await tx.slot.createMany({
        data: slots.flatMap((batch) => slotRows(garage.id, batch)),
      });

      return toGarageView(
        await tx.garage.findUniqueOrThrow({
          where: { id: garage.id },
          select: garageSelect,
        }),
      );
    });
  }

  async addSlotsForManager(
    managerId: string,
    garageId: string,
    batch: SlotBatch,
  ): Promise<GarageView> {
    return this.prisma.$transaction(async (tx) => {
      const garage = await tx.garage.findFirst({
        where: { id: garageId, ...managerGarageScope(managerId) },
        select: { id: true },
      });
      if (!garage) throw new NotFoundException("Garage not found.");

      await tx.slot.createMany({ data: slotRows(garage.id, batch) });
      return toGarageView(
        await tx.garage.findUniqueOrThrow({
          where: { id: garage.id },
          select: garageSelect,
        }),
      );
    });
  }

  async listForManager(managerId: string): Promise<GarageView[]> {
    const garages = await this.prisma.garage.findMany({
      where: managerGarageScope(managerId),
      select: garageSelect,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return garages.map(toGarageView);
  }

  async findForManager(
    managerId: string,
    garageId: string,
  ): Promise<GarageView | null> {
    const garage = await this.prisma.garage.findFirst({
      where: { id: garageId, ...managerGarageScope(managerId) },
      select: garageSelect,
    });
    return garage ? toGarageView(garage) : null;
  }
}
