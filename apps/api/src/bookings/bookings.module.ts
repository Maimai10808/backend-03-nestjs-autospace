import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PrismaModule } from "../prisma/prisma.module";
import { BookingsResolver } from "./bookings.resolver";
import { BookingsService } from "./bookings.service";

@Module({
  imports: [AuthModule, PrismaModule],
  providers: [BookingsResolver, BookingsService],
})
export class BookingsModule {}
