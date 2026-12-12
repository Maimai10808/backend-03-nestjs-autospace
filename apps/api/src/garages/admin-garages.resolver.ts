import { ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { Args, ID, Int, Mutation, Query, Resolver } from "@nestjs/graphql";
import { GetUser, Roles } from "../auth/auth-context";
import { AuthGuard } from "../auth/auth.guard";
import type { CurrentUser } from "../auth/current-user.model";
import {
  AdminGarage,
  AdminGarageDetail,
  AdminGaragePage,
} from "./admin-garage.model";
import { AdminGaragesService } from "./admin-garages.service";

@Resolver(() => AdminGarage)
@UseGuards(AuthGuard)
@Roles(["admin"])
export class AdminGaragesResolver {
  constructor(private readonly garages: AdminGaragesService) {}

  @Query(() => AdminGaragePage)
  adminGarages(
    @Args("skip", { type: () => Int, defaultValue: 0 }) skip: number,
    @Args("take", { type: () => Int, defaultValue: 20 }) take: number,
    @Args("verified", { type: () => Boolean, nullable: true })
    verified?: boolean | null,
  ) {
    return this.garages.list(skip, take, verified);
  }

  @Query(() => AdminGarageDetail)
  adminGarage(@Args("id", { type: () => ID }, ParseUUIDPipe) id: string) {
    return this.garages.detail(id);
  }

  @Mutation(() => AdminGarage)
  setGarageVerified(
    @Args("garageId", { type: () => ID }, ParseUUIDPipe) id: string,
    @Args("verified", { type: () => Boolean }) verified: boolean,
    @GetUser() admin: CurrentUser,
  ) {
    return this.garages.setVerified(id, verified, admin.id);
  }
}
