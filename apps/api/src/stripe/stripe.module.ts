import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { BookingsModule } from "../bookings/bookings.module";
import { PrismaModule } from "../prisma/prisma.module";
import { StripeController } from "./stripe.controller";
import { StripeGateway } from "./stripe.gateway";
import { StripeService } from "./stripe.service";

@Module({
  imports: [AuthModule, BookingsModule, PrismaModule],
  controllers: [StripeController],
  providers: [StripeGateway, StripeService],
})
export class StripeModule {}
