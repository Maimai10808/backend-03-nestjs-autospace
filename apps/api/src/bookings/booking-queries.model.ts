import {
  Field,
  GraphQLISODateTime,
  ID,
  InputType,
  Int,
  ObjectType,
  OmitType,
} from "@nestjs/graphql";
import { BookingStatus, VehicleType } from "../generated/prisma/client";
import { CreateBookingInput } from "./booking.model";
import { BookingProgress, type VisitEvent } from "./visit.model";

@InputType()
export class QuoteInput extends OmitType(CreateBookingInput, [
  "expectedTotalCents",
  "phone",
  "vehiclePlate",
] as const) {}

@ObjectType()
export class BookingQuote {
  @Field(() => Int) hourlyRateCents!: number;
  @Field(() => Int) parkingCents!: number;
  @Field(() => Int) pickupCents!: number;
  @Field(() => Int) dropoffCents!: number;
  @Field(() => Int) totalCents!: number;
  @Field(() => String) currency!: "USD";
}

// 只供顾客本人查看。保留付款中的状态，列表不会返回这些地址。
@ObjectType()
export class BookingReceipt extends BookingProgress {
  @Field(() => ID) garageId!: string;
  @Field(() => String) garageName!: string;
  @Field(() => VehicleType) type!: VehicleType;
  @Field(() => String) vehiclePlate!: string;
  @Field(() => GraphQLISODateTime) startsAt!: Date;
  @Field(() => GraphQLISODateTime) endsAt!: Date;
  @Field(() => BookingQuote) quote!: BookingQuote;
  @Field(() => String, { nullable: true }) pickupLocation!: string | null;
  @Field(() => String, { nullable: true }) dropoffLocation!: string | null;
}

@ObjectType()
export class BookingCard {
  @Field(() => ID) id!: string;
  @Field(() => ID) garageId!: string;
  @Field(() => VehicleType) type!: VehicleType;
  @Field(() => String) customerName!: string;
  @Field(() => String) vehiclePlate!: string;
  @Field(() => BookingStatus) status!: BookingStatus;
  @Field(() => GraphQLISODateTime) startsAt!: Date;
  @Field(() => GraphQLISODateTime) endsAt!: Date;
  @Field(() => Int) hourlyRateCents!: number;
  @Field(() => Int) totalCents!: number;
  @Field(() => Boolean) hasPickup!: boolean;
  @Field(() => Boolean) hasDropoff!: boolean;

  // 仅供字段解析器使用，不直接出现在 GraphQL schema 中。
  garage!: { name: string };
  events!: VisitEvent[];
}

@ObjectType()
export class BookingPage {
  @Field(() => Int) total!: number;
  @Field(() => [BookingCard]) items!: BookingCard[];
}
