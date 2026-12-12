import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PrismaModule } from "../prisma/prisma.module";
import { CompaniesResolver } from "./companies.resolver";
import { CompaniesService } from "./companies.service";

@Module({
  imports: [AuthModule, PrismaModule],
  providers: [CompaniesResolver, CompaniesService],
})
export class CompaniesModule {}
