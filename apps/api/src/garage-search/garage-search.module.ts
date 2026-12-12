import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { GarageSearchResolver } from "./garage-search.resolver";
import { GarageSearchService } from "./garage-search.service";

@Module({
  imports: [PrismaModule],
  providers: [GarageSearchResolver, GarageSearchService],
})
export class GarageSearchModule {}
