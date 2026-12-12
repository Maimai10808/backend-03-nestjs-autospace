import {
  Field,
  GraphQLISODateTime,
  ID,
  Int,
  ObjectType,
} from "@nestjs/graphql";
import { GarageView } from "./garage.model";

@ObjectType()
export class AdminGarage {
  @Field(() => ID) id!: string;
  @Field(() => String) name!: string;
  @Field(() => String) companyName!: string;
  @Field(() => Boolean) verified!: boolean;
  @Field(() => Int) slotCount!: number;
}

@ObjectType()
export class AdminGaragePage {
  @Field(() => Int) total!: number;
  @Field(() => [AdminGarage]) items!: AdminGarage[];
}

@ObjectType()
class GarageReviewView {
  @Field(() => Boolean) verified!: boolean;
  @Field(() => String) adminName!: string;
  @Field(() => GraphQLISODateTime) reviewedAt!: Date;
}

// 历史记录只出现在管理员详情中。
@ObjectType()
export class AdminGarageDetail extends GarageView {
  @Field(() => [GarageReviewView]) reviews!: GarageReviewView[];
}
