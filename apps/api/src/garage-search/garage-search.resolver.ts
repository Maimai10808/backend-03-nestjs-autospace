import { BadRequestException } from "@nestjs/common";
import { Args, Query, Resolver } from "@nestjs/graphql";
import { garageSearchSchema } from "./garage-search.input";
import { GarageSearchInput, GarageSearchResult } from "./garage-search.model";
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
}
