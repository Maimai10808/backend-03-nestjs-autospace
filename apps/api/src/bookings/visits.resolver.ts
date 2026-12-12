import { ParseUUIDPipe, UseGuards } from "@nestjs/common";
import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";
import { GetUser, Roles } from "../auth/auth-context";
import { AuthGuard } from "../auth/auth.guard";
import type { CurrentUser } from "../auth/current-user.model";
import { BookingProgress, VisitAction } from "./visit.model";
import { VisitsService } from "./visits.service";

@Resolver(() => BookingProgress)
@UseGuards(AuthGuard)
export class VisitsResolver {
  constructor(private readonly visits: VisitsService) {}

  @Query(() => BookingProgress)
  @Roles(["customer", "manager"])
  bookingProgress(
    @Args("bookingId", { type: () => ID }, ParseUUIDPipe) id: string,
    @GetUser() user: CurrentUser,
  ) {
    return this.visits.progress(user, id);
  }

  @Mutation(() => BookingProgress)
  @Roles(["manager"])
  recordVisit(
    @Args("bookingId", { type: () => ID }, ParseUUIDPipe) id: string,
    @Args("action", { type: () => VisitAction }) action: VisitAction,
    @GetUser() user: CurrentUser,
  ) {
    return this.visits.record(user, id, action);
  }
}
