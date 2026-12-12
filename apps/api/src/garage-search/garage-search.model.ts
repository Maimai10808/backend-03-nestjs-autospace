import { Field, Float, ID, InputType, Int, ObjectType } from "@nestjs/graphql";
import { VehicleType } from "../generated/prisma/client";

@InputType()
class GarageSearchBoundsInput {
  @Field(() => Float)
  north!: number;

  @Field(() => Float)
  south!: number;

  @Field(() => Float)
  east!: number;

  @Field(() => Float)
  west!: number;
}

@InputType()
export class GarageSearchInput {
  @Field(() => String)
  startsAt!: string;

  @Field(() => String)
  endsAt!: string;

  @Field(() => String, { nullable: true })
  zone?: string | null;

  @Field(() => VehicleType, { nullable: true })
  type?: VehicleType | null;

  @Field(() => Int, { nullable: true })
  maxHourlyRateCents?: number | null;

  @Field(() => GarageSearchBoundsInput, { nullable: true })
  bounds?: GarageSearchBoundsInput | null;
}

@ObjectType()
export class GarageAvailability {
  @Field(() => VehicleType)
  type!: VehicleType;

  @Field(() => Int)
  count!: number;

  @Field(() => Int)
  hourlyRateCents!: number;
}

@ObjectType()
export class GarageSearchResult {
  @Field(() => ID)
  id!: string;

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

  @Field(() => [GarageAvailability])
  availability!: GarageAvailability[];
}

@ObjectType()
export class PublicGarage extends GarageSearchResult {
  @Field(() => [VehicleType])
  supportedTypes!: VehicleType[];
}
