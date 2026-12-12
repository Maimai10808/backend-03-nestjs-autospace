import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PrismaModule } from "../prisma/prisma.module";
import { AdminGaragesResolver } from "./admin-garages.resolver";
import { AdminGaragesService } from "./admin-garages.service";
import { GaragesResolver } from "./garages.resolver";
import { GaragesService } from "./garages.service";

@Module({
  imports: [AuthModule, PrismaModule],
  providers: [
    GaragesResolver,
    GaragesService,
    AdminGaragesResolver,
    AdminGaragesService,
  ],
})
export class GaragesModule {}
