import { Field, ID, InputType, ObjectType } from "@nestjs/graphql";
import { UserRole } from "../generated/prisma/client";

@ObjectType()
class CompanyMember {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  name!: string;

  @Field(() => UserRole)
  role!: UserRole;
}

@ObjectType()
export class Company {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  name!: string;

  @Field(() => [CompanyMember])
  members!: CompanyMember[];
}

@InputType()
export class CreateCompanyInput {
  @Field(() => String)
  name!: string;
}
