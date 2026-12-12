import {
  Field,
  GraphQLISODateTime,
  ID,
  Int,
  ObjectType,
  registerEnumType,
} from "@nestjs/graphql";
import { BookingStatus } from "../generated/prisma/client";

export enum VisitAction {
  CHECK_IN = "CHECK_IN",
  CHECK_OUT = "CHECK_OUT",
}

registerEnumType(VisitAction, { name: "VisitAction" });

@ObjectType()
export class VisitEvent {
  @Field(() => ID)
  id!: string;

  @Field(() => Int)
  step!: number;

  @Field(() => BookingStatus)
  status!: BookingStatus;

  @Field(() => GraphQLISODateTime)
  occurredAt!: Date;

  @Field(() => String, { nullable: true })
  actorName!: string | null;
}

@ObjectType()
export class BookingProgress {
  @Field(() => ID)
  id!: string;

  @Field(() => BookingStatus)
  status!: BookingStatus;

  @Field(() => [VisitEvent])
  timeline!: VisitEvent[];
}
