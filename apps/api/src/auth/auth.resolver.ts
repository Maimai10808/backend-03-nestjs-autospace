import { UseGuards } from "@nestjs/common";
import { Query, Resolver } from "@nestjs/graphql";
import { GetUser, Roles } from "./auth-context";
import { AuthGuard } from "./auth.guard";
import { CurrentUser } from "./current-user.model";

@Resolver(() => CurrentUser)
@UseGuards(AuthGuard)
export class AuthResolver {
  @Query(() => CurrentUser)
  me(@GetUser() user: CurrentUser): CurrentUser {
    return user;
  }

  @Query(() => CurrentUser)
  @Roles(["admin"])
  adminMe(@GetUser() user: CurrentUser): CurrentUser {
    return user;
  }
}
