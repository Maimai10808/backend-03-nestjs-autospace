import {
  Field,
  ID,
  InputType,
  Int,
  ObjectType,
  registerEnumType,
} from "@nestjs/graphql";
import { BookingStatus, VehicleType } from "../generated/prisma/client";

registerEnumType(BookingStatus, { name: "BookingStatus" });

@InputType()
export class CreateBookingInput {
  @Field(() => ID)
  garageId!: string;

  @Field(() => VehicleType)
  type!: VehicleType;

  @Field(() => String)
  startsAt!: string;

  @Field(() => String)
  endsAt!: string;

  @Field(() => Int, { nullable: true })
  expectedTotalCents?: number | null;

  @Field(() => String)
  vehiclePlate!: string;

  @Field(() => String)
  phone!: string;

  @Field(() => String, { nullable: true })
  pickupLocation?: string | null;

  @Field(() => String, { nullable: true })
  dropoffLocation?: string | null;
}

@ObjectType("Booking")
export class BookingView {
  @Field(() => ID)
  id!: string;

  @Field(() => ID)
  garageId!: string;

  @Field(() => ID)
  slotId!: string;

  @Field(() => ID)
  customerId!: string;

  @Field(() => VehicleType)
  type!: VehicleType;

  @Field(() => String)
  startsAt!: string;

  @Field(() => String)
  endsAt!: string;

  @Field(() => Int)
  hourlyRateCents!: number;

  @Field(() => Int)
  totalCents!: number;

  @Field(() => String)
  currency!: "USD";

  @Field(() => BookingStatus)
  status!: BookingStatus;
}
