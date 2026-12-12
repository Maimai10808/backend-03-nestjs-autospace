import { BadRequestException, ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  Args,
  ID,
  Int,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from "@nestjs/graphql";
import { GetUser, Roles } from "../auth/auth-context";
import { AuthGuard } from "../auth/auth.guard";
import type { CurrentUser } from "../auth/current-user.model";
import { garageIdSchema } from "../garages/garage.input";
import { quoteSchema } from "./booking.input";
import {
  BookingCard,
  BookingPage,
  BookingQuote,
  BookingReceipt,
  QuoteInput,
} from "./booking-queries.model";
import { BookingQueriesService } from "./booking-queries.service";
import { BookingsService } from "./bookings.service";
import { VisitEvent } from "./visit.model";

@Resolver(() => BookingCard)
@UseGuards(AuthGuard)
export class BookingQueriesResolver {
  constructor(
    private readonly queries: BookingQueriesService,
    private readonly bookings: BookingsService,
    private readonly config: ConfigService,
  ) {}

  @Query(() => BookingPage)
  @Roles(["customer"])
  myBookings(
    @GetUser() user: CurrentUser,
    @Args("skip", { type: () => Int, defaultValue: 0 }) skip: number,
    @Args("take", { type: () => Int, defaultValue: 20 }) take: number,
  ) {
    return this.queries.mine(user.id, skip, take);
  }

  @Query(() => BookingPage)
  @Roles(["manager"])
  companyBookings(
    @GetUser() user: CurrentUser,
    @Args("skip", { type: () => Int, defaultValue: 0 }) skip: number,
    @Args("take", { type: () => Int, defaultValue: 20 }) take: number,
    @Args("garageId", { type: () => ID, nullable: true })
    garageId?: string | null,
  ) {
    if (garageId != null && !garageIdSchema.safeParse(garageId).success)
      throw new BadRequestException("Invalid garage ID.");
    return this.queries.company(user.id, skip, take, garageId);
  }

  @Query(() => BookingReceipt)
  @Roles(["customer"])
  myBooking(
    @GetUser() user: CurrentUser,
    @Args("id", { type: () => ID }, ParseUUIDPipe) id: string,
  ) {
    return this.queries.receipt(user.id, id);
  }

  @Query(() => BookingQuote)
  @Roles(["customer"])
  quoteBooking(@Args("input") input: QuoteInput) {
    const parsed = quoteSchema.safeParse(input);
    if (!parsed.success)
      throw new BadRequestException("Invalid quotation details.");
    return this.bookings.quote(
      parsed.data,
      this.config.getOrThrow("STRIPE_MODE") !== "off",
    );
  }

  @ResolveField(() => String)
  garageName(@Parent() row: BookingCard) {
    return row.garage.name;
  }

  @ResolveField(() => [VisitEvent])
  timeline(@Parent() row: BookingCard) {
    return row.events;
  }
}
