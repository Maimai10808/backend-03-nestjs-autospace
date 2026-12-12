import {
  BadRequestException,
  ForbiddenException,
  UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Args, Mutation, Resolver } from "@nestjs/graphql";
import { GetUser, Roles } from "../auth/auth-context";
import { AuthGuard } from "../auth/auth.guard";
import { CurrentUser } from "../auth/current-user.model";
import { createBookingSchema } from "./booking.input";
import { BookingView, CreateBookingInput } from "./booking.model";
import { BookingsService } from "./bookings.service";

@Resolver(() => BookingView)
@UseGuards(AuthGuard)
@Roles(["customer"])
export class BookingsResolver {
  constructor(
    private readonly bookings: BookingsService,
    private readonly config: ConfigService,
  ) {}

  @Mutation(() => BookingView)
  createBooking(
    @Args("input") input: CreateBookingInput,
    @GetUser() user: CurrentUser,
  ) {
    if (this.config.getOrThrow("STRIPE_MODE") !== "off") {
      throw new ForbiddenException("Use Checkout to make a reservation.");
    }
    const parsed = createBookingSchema.safeParse(input);
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues.map(({ path, message }) =>
          path.length ? path.join(".") + ": " + message : message,
        ),
      );
    }
    return this.bookings.createForCustomer(user.id, parsed.data);
  }
}
