import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PrismaModule } from "../prisma/prisma.module";
import { GaragesResolver } from "./garages.resolver";
import { GaragesService } from "./garages.service";

@Module({
  imports: [AuthModule, PrismaModule],
  providers: [GaragesResolver, GaragesService],
})
export class GaragesModule {}
