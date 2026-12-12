import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  AdminGarage,
  AdminGarageDetail,
  AdminGaragePage,
} from "./admin-garage.model";
import { garageSelect, toGarageView } from "./garages.service";

const summary = {
  id: true,
  name: true,
  verified: true,
  company: { select: { name: true } },
  _count: { select: { slots: true } },
} satisfies Prisma.GarageSelect;

type Row = Prisma.GarageGetPayload<{ select: typeof summary }>;

function toSummary({ company, _count, ...garage }: Row): AdminGarage {
  return { ...garage, companyName: company.name, slotCount: _count.slots };
}

@Injectable()
export class AdminGaragesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    skip: number,
    take: number,
    verified?: boolean | null,
  ): Promise<AdminGaragePage> {
    if (
      !Number.isInteger(skip) ||
      skip < 0 ||
      !Number.isInteger(take) ||
      take < 1 ||
      take > 50
    ) {
      throw new BadRequestException("Use skip >= 0 and take between 1 and 50.");
    }
    // false 是有效筛选值。只有 null 或缺省表示全部。
    const where = verified == null ? {} : { verified };
    const [total, rows] = await this.prisma.$transaction(
      [
        this.prisma.garage.count({ where }),
        this.prisma.garage.findMany({
          where,
          skip,
          take,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: summary,
        }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return { total, items: rows.map(toSummary) };
  }

  async detail(id: string): Promise<AdminGarageDetail> {
    // 分步查询，既共享同一快照，又避免在同一个连接上并发加载多组关联。
    return this.prisma.$transaction(
      async (tx) => {
        const garage = await tx.garage.findUnique({
          where: { id },
          select: garageSelect,
        });
        if (!garage) throw new NotFoundException("Garage not found.");

        const reviews = await tx.garageReview.findMany({
          where: { garageId: id },
          orderBy: { id: "desc" },
          take: 20,
          select: {
            verified: true,
            reviewedAt: true,
            admin: { select: { name: true } },
          },
        });
        return {
          ...toGarageView(garage),
          reviews: reviews.map(({ admin, ...event }) => ({
            ...event,
            adminName: admin.name,
          })),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }

  setVerified(
    id: string,
    verified: boolean,
    adminId: string,
  ): Promise<AdminGarage> {
    return this.prisma.$transaction(
      async (tx) => {
        const [current] = await tx.$queryRaw<{ verified: boolean }[]>`
          SELECT verified FROM garages WHERE id = ${id}::uuid FOR UPDATE
        `;
        if (!current) throw new NotFoundException("Garage not found.");

        // 行锁内比较目标值。重复点击相同决定，不新增记录。
        if (current.verified !== verified) {
          await tx.garage.update({ where: { id }, data: { verified } });
          await tx.garageReview.create({
            data: { garageId: id, verified, adminId },
          });
        }
        return toSummary(
          await tx.garage.findUniqueOrThrow({
            where: { id },
            select: summary,
          }),
        );
      },
      { isolationLevel: "ReadCommitted" },
    );
  }
}
