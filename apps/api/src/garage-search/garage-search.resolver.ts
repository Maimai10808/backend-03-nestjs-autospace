import { BadRequestException, ParseUUIDPipe } from "@nestjs/common";
import { Args, ID, Query, Resolver } from "@nestjs/graphql";
import { garageSearchSchema } from "./garage-search.input";
import {
  GarageSearchInput,
  GarageSearchResult,
  PublicGarage,
} from "./garage-search.model";
import { GarageSearchService } from "./garage-search.service";

@Resolver(() => GarageSearchResult)
export class GarageSearchResolver {
  constructor(private readonly garageSearch: GarageSearchService) {}

  @Query(() => [GarageSearchResult])
  searchGarages(@Args("input") input: GarageSearchInput) {
    const result = garageSearchSchema.safeParse(input);
    if (!result.success) {
      const message = result.error.issues.map((issue) => {
        const field = issue.path.join(".");
        return field ? field + ": " + issue.message : issue.message;
      });
      throw new BadRequestException(message);
    }
    return this.garageSearch.search(result.data);
  }

  @Query(() => [String])
  garageAreas() {
    return this.garageSearch.areas();
  }

  @Query(() => PublicGarage)
  publicGarage(
    @Args("id", { type: () => ID }, ParseUUIDPipe) id: string,
    @Args("startsAt") startsAt: string,
    @Args("endsAt") endsAt: string,
  ) {
    const parsed = garageSearchSchema.safeParse({ startsAt, endsAt });
    if (!parsed.success)
      throw new BadRequestException("Invalid parking window.");
    return this.garageSearch.detail(id, parsed.data);
  }
}
