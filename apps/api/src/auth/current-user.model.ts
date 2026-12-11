import { Field, ID, ObjectType, registerEnumType } from "@nestjs/graphql";
import { UserRole } from "../generated/prisma/client";

registerEnumType(UserRole, { name: "UserRole" });

@ObjectType()
export class CurrentUser {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  name!: string;

  @Field(() => String)
  email!: string;

  @Field(() => UserRole)
  role!: UserRole;
}
