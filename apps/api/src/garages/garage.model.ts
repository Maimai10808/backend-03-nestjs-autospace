import {
  Field,
  Float,
  ID,
  InputType,
  Int,
  ObjectType,
  registerEnumType,
} from "@nestjs/graphql";
import { VehicleType } from "../generated/prisma/client";

registerEnumType(VehicleType, { name: "VehicleType" });

@ObjectType()
class GarageSlot {
  @Field(() => ID)
  id!: string;

  @Field(() => VehicleType)
  type!: VehicleType;

  @Field(() => Int)
  hourlyRateCents!: number;

  @Field(() => Int, { nullable: true })
  lengthCm!: number | null;

  @Field(() => Int, { nullable: true })
  widthCm!: number | null;

  @Field(() => Int, { nullable: true })
  heightCm!: number | null;
}

@ObjectType("Garage")
export class GarageView {
  @Field(() => ID)
  id!: string;

  @Field(() => ID)
  companyId!: string;

  @Field(() => String)
  name!: string;

  @Field(() => String)
  description!: string;

  @Field(() => String)
  address!: string;

  @Field(() => String)
  zone!: string;

  @Field(() => Float)
  latitude!: number;

  @Field(() => Float)
  longitude!: number;

  @Field(() => Boolean)
  verified!: boolean;

  @Field(() => [GarageSlot])
  slots!: GarageSlot[];
}

@InputType()
export class SlotBatchInput {
  @Field(() => VehicleType)
  type!: VehicleType;

  @Field(() => Int)
  count!: number;

  @Field(() => Int)
  hourlyRateCents!: number;

  @Field(() => Int, { nullable: true })
  lengthCm?: number | null;

  @Field(() => Int, { nullable: true })
  widthCm?: number | null;

  @Field(() => Int, { nullable: true })
  heightCm?: number | null;
}

@InputType()
export class CreateGarageInput {
  @Field(() => String)
  name!: string;

  @Field(() => String, { nullable: true })
  description?: string | null;

  @Field(() => String)
  address!: string;

  @Field(() => String)
  zone!: string;

  @Field(() => Float)
  latitude!: number;

  @Field(() => Float)
  longitude!: number;

  @Field(() => [SlotBatchInput])
  slots!: SlotBatchInput[];
}
