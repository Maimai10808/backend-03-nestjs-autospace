import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { withoutOverlappingBookings } from "../parking/availability";
import { PrismaService } from "../prisma/prisma.service";
import type { GarageSearchCriteria } from "./garage-search.input";
import type {
  GarageAvailability,
  GarageSearchResult,
  PublicGarage,
} from "./garage-search.model";

@Injectable()
export class GarageSearchService {
  constructor(private readonly prisma: PrismaService) {}

  async areas() {
    const rows = await this.prisma.garageAddress.groupBy({
      by: ["zone"],
      where: { garage: { verified: true } },
      orderBy: { zone: "asc" },
    });
    return rows.map((row) => row.zone);
  }

  detail(id: string, window: GarageSearchCriteria): Promise<PublicGarage> {
    return this.prisma.$transaction(
      async (tx) => {
        const row = await tx.garage.findFirst({
          where: { id, verified: true },
          select: {
            id: true,
            name: true,
            description: true,
            verified: true,
            address: {
              select: {
                address: true,
                zone: true,
                latitude: true,
                longitude: true,
              },
            },
          },
        });
        if (!row?.address) throw new NotFoundException("Garage not found.");
        const { address, ...garage } = row;
        const types = await tx.slot.groupBy({
          by: ["type"],
          where: { garageId: id },
          orderBy: { type: "asc" },
        });
        const free = await tx.slot.groupBy({
          by: ["type"],
          where: { garageId: id, bookings: withoutOverlappingBookings(window) },
          _count: { _all: true },
          _min: { hourlyRateCents: true },
          orderBy: { type: "asc" },
        });
        return {
          ...garage,
          ...address,
          supportedTypes: types.map((t) => t.type),
          availability: free.map(({ type, _count, _min }) => ({
            type,
            count: _count._all,
            hourlyRateCents: _min.hourlyRateCents!,
          })),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  async search({
    startsAt,
    endsAt,
    zone,
    type,
    maxHourlyRateCents,
    bounds,
  }: GarageSearchCriteria): Promise<GarageSearchResult[]> {
    const availableSlot: Prisma.SlotWhereInput = {
      type: type ?? undefined,
      hourlyRateCents:
        maxHourlyRateCents == null ? undefined : { lte: maxHourlyRateCents },
      bookings: withoutOverlappingBookings({ startsAt, endsAt }),
    };

    return this.prisma.$transaction(
      async (tx) => {
        const garages = await tx.garage.findMany({
          where: {
            verified: true,
            address: {
              isNot: null,
              is: {
                zone: zone ?? undefined,
                latitude: bounds
                  ? { gte: bounds.south, lte: bounds.north }
                  : undefined,
                longitude: bounds
                  ? { gte: bounds.west, lte: bounds.east }
                  : undefined,
              },
            },
            slots: { some: availableSlot },
          },
          select: {
            id: true,
            name: true,
            description: true,
            verified: true,
            address: {
              select: {
                address: true,
                zone: true,
                latitude: true,
                longitude: true,
              },
            },
          },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          take: 50,
        });
        if (garages.length === 0) return [];

        const groups = await tx.slot.groupBy({
          by: ["garageId", "type"],
          where: {
            ...availableSlot,
            garageId: { in: garages.map(({ id }) => id) },
          },
          _count: { _all: true },
          _min: { hourlyRateCents: true },
          orderBy: { type: "asc" },
        });

        const availabilityByGarage = new Map<string, GarageAvailability[]>();
        for (const { garageId, type, _count, _min } of groups) {
          if (_min.hourlyRateCents === null) continue;
          const availability = availabilityByGarage.get(garageId) ?? [];
          availability.push({
            type,
            count: _count._all,
            hourlyRateCents: _min.hourlyRateCents,
          });
          availabilityByGarage.set(garageId, availability);
        }

        return garages.flatMap(({ address, ...garage }) => {
          const availability = availabilityByGarage.get(garage.id);
          return address && availability
            ? [{ ...garage, ...address, availability }]
            : [];
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}
