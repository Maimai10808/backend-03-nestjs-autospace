import { ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";
import { GetUser, Roles } from "../auth/auth-context";
import { AuthGuard } from "../auth/auth.guard";
import type { CurrentUser } from "../auth/current-user.model";
import { ValetLeg } from "../generated/prisma/client";
import { ValetTaskView } from "./valet.model";
import { ValetService } from "./valet.service";

@Resolver(() => ValetTaskView)
@UseGuards(AuthGuard)
@Roles(["valet"])
export class ValetResolver {
  constructor(private readonly valet: ValetService) {}

  @Query(() => [ValetTaskView])
  valetTasks(@GetUser() user: CurrentUser) {
    return this.valet.list(user.id);
  }

  @Mutation(() => ValetTaskView)
  claimValetTask(
    @Args("bookingId", { type: () => ID }, ParseUUIDPipe) id: string,
    @Args("leg", { type: () => ValetLeg }) leg: ValetLeg,
    @GetUser() user: CurrentUser,
  ) {
    return this.valet.run(user.id, id, leg, { kind: "claim" });
  }

  @Mutation(() => ValetTaskView)
  completeValetTask(
    @Args("bookingId", { type: () => ID }, ParseUUIDPipe) id: string,
    @Args("leg", { type: () => ValetLeg }) leg: ValetLeg,
    @Args("code", { type: () => String }) code: string,
    @GetUser() user: CurrentUser,
  ) {
    return this.valet.run(user.id, id, leg, { kind: "complete", code });
  }

  // AuthGuard 的方法级角色优先于类级角色。
  @Roles(["customer"])
  @Query(() => String)
  handoffCode(
    @Args("bookingId", { type: () => ID }, ParseUUIDPipe) id: string,
    @Args("leg", { type: () => ValetLeg }) leg: ValetLeg,
    @GetUser() user: CurrentUser,
  ) {
    return this.valet.handoffCode(user.id, id, leg);
  }
}
