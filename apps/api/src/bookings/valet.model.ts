import {
  Field,
  GraphQLISODateTime,
  ID,
  ObjectType,
  registerEnumType,
} from "@nestjs/graphql";
import { BookingStatus, ValetLeg } from "../generated/prisma/client";

registerEnumType(ValetLeg, { name: "ValetLeg" });
export enum TaskStatus {
  AVAILABLE = "AVAILABLE",
  ASSIGNED = "ASSIGNED",
  COMPLETED = "COMPLETED",
}
registerEnumType(TaskStatus, { name: "ValetTaskStatus" });

@ObjectType("ValetTask")
export class ValetTaskView {
  @Field(() => ID) bookingId!: string;
  @Field(() => ValetLeg) leg!: ValetLeg;
  @Field(() => String) location!: string;
  @Field(() => String) garageName!: string;
  @Field(() => GraphQLISODateTime) scheduledAt!: Date;
  @Field(() => TaskStatus) status!: TaskStatus;
  @Field(() => BookingStatus) bookingStatus!: BookingStatus;
  @Field(() => Boolean) assignedToMe!: boolean;
}
