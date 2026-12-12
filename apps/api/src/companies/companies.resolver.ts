import { BadRequestException, UseGuards } from "@nestjs/common";
import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";
import { z } from "zod";
import { GetUser, Roles } from "../auth/auth-context";
import { AuthGuard } from "../auth/auth.guard";
import { CurrentUser } from "../auth/current-user.model";
import { Company, CreateCompanyInput } from "./company.model";
import { CompaniesService } from "./companies.service";

const companyNameSchema = z.string().trim().min(2).max(75);
const companyIdSchema = z.uuid();

@Resolver(() => Company)
@UseGuards(AuthGuard)
@Roles(["manager"])
export class CompaniesResolver {
  constructor(private readonly companies: CompaniesService) {}

  @Mutation(() => Company)
  createCompany(
    @Args("input") input: CreateCompanyInput,
    @GetUser() user: CurrentUser,
  ) {
    const name = companyNameSchema.safeParse(input.name);
    if (!name.success) {
      throw new BadRequestException(
        "Company name must contain 2 to 75 characters.",
      );
    }

    return this.companies.createForManager(user.id, name.data);
  }

  @Query(() => Company, { nullable: true })
  myCompany(@GetUser() user: CurrentUser) {
    return this.companies.findForManager(user.id);
  }

  @Query(() => Company, { nullable: true })
  company(
    @Args("id", { type: () => ID }) id: string,
    @GetUser() user: CurrentUser,
  ) {
    if (!companyIdSchema.safeParse(id).success) {
      throw new BadRequestException("Invalid company ID.");
    }
    return this.companies.findForManager(user.id, id);
  }
}
