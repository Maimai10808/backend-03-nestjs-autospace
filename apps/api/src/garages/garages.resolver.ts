import { BadRequestException, UseGuards } from "@nestjs/common";
import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";
import { GetUser, Roles } from "../auth/auth-context";
import { AuthGuard } from "../auth/auth.guard";
import { CurrentUser } from "../auth/current-user.model";
import {
  createGarageSchema,
  garageIdSchema,
  slotBatchSchema,
} from "./garage.input";
import { CreateGarageInput, GarageView, SlotBatchInput } from "./garage.model";
import { GaragesService } from "./garages.service";

function validateGarageId(value: string): string {
  const result = garageIdSchema.safeParse(value);
  if (!result.success) throw new BadRequestException("Invalid garage ID.");
  return result.data;
}

@Resolver(() => GarageView)
@UseGuards(AuthGuard)
@Roles(["manager"])
export class GaragesResolver {
  constructor(private readonly garages: GaragesService) {}

  @Mutation(() => GarageView)
  createGarage(
    @Args("input") input: CreateGarageInput,
    @GetUser() user: CurrentUser,
  ) {
    const result = createGarageSchema.safeParse(input);
    if (!result.success)
      throw new BadRequestException("Invalid garage details or initial slots.");
    return this.garages.createForManager(user.id, result.data);
  }

  @Mutation(() => GarageView)
  addSlots(
    @Args("garageId", { type: () => ID }) garageId: string,
    @Args("batch") batch: SlotBatchInput,
    @GetUser() user: CurrentUser,
  ) {
    const id = validateGarageId(garageId);
    const result = slotBatchSchema.safeParse(batch);
    if (!result.success) throw new BadRequestException("Invalid slot batch.");
    return this.garages.addSlotsForManager(user.id, id, result.data);
  }

  @Query(() => [GarageView])
  myGarages(@GetUser() user: CurrentUser) {
    return this.garages.listForManager(user.id);
  }

  @Query(() => GarageView, { nullable: true })
  myGarage(
    @Args("id", { type: () => ID }) id: string,
    @GetUser() user: CurrentUser,
  ) {
    return this.garages.findForManager(user.id, validateGarageId(id));
  }
}
