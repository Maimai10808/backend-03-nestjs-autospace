import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(config: ConfigService) {
    super({
      adapter: new PrismaPg({
        connectionString: config.getOrThrow<string>("DATABASE_URL"),
        connectionTimeoutMillis: 1_500,
        query_timeout: 1_500,
      }),
    });
  }

  async onModuleInit() {
    try {
      await this.$connect();
      await this.ping();
    } catch {
      await this.$disconnect();
      throw new Error(
        "PostgreSQL is unavailable. Check the database and DATABASE_URL.",
      );
    }
  }

  async ping() {
    await this.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
