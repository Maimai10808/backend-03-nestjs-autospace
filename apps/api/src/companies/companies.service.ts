import { ConflictException, Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type { Company } from "./company.model";

const companySelect = {
  id: true,
  name: true,
  memberships: {
    orderBy: { userId: "asc" },
    select: { user: { select: { id: true, name: true, role: true } } },
  },
} satisfies Prisma.CompanySelect;

type CompanyRecord = Prisma.CompanyGetPayload<{ select: typeof companySelect }>;

function toCompanyView({ id, name, memberships }: CompanyRecord): Company {
  return { id, name, members: memberships.map(({ user }) => user) };
}

@Injectable()
export class CompaniesService {
  constructor(private readonly prisma: PrismaService) {}

  async createForManager(managerId: string, name: string): Promise<Company> {
    try {
      const record = await this.prisma.company.create({
        data: {
          name,
          memberships: { create: { userId: managerId } },
        },
        select: companySelect,
      });
      return toCompanyView(record);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException(
          "This manager already belongs to a company.",
        );
      }
      throw error;
    }
  }

  async findForManager(
    managerId: string,
    companyId?: string,
  ): Promise<Company | null> {
    const record = await this.prisma.company.findFirst({
      where: {
        memberships: { some: { userId: managerId } },
        ...(companyId === undefined ? {} : { id: companyId }),
      },
      select: companySelect,
    });
    return record ? toCompanyView(record) : null;
  }
}
