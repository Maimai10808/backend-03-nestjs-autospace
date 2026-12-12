import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PrismaModule } from "../prisma/prisma.module";
import { BookingQueriesResolver } from "./booking-queries.resolver";
import { BookingQueriesService } from "./booking-queries.service";
import { BookingsResolver } from "./bookings.resolver";
import { BookingsService } from "./bookings.service";
import { ValetResolver } from "./valet.resolver";
import { ValetService } from "./valet.service";
import { VisitsResolver } from "./visits.resolver";
import { VisitsService } from "./visits.service";

@Module({
  imports: [AuthModule, PrismaModule],
  providers: [
    BookingsResolver,
    BookingsService,
    BookingQueriesResolver,
    BookingQueriesService,
    VisitsResolver,
    VisitsService,
    ValetResolver,
    ValetService,
  ],
  exports: [BookingsService],
})
export class BookingsModule {}
