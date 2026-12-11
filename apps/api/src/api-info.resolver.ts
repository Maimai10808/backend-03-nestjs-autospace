import { Field, ObjectType, Query, Resolver } from "@nestjs/graphql";
import { PrismaService } from "./prisma/prisma.service";

@ObjectType()
class ApiInfo {
  @Field(() => String)
  name!: string;
}

@Resolver()
export class ApiInfoResolver {
  constructor(private readonly prisma: PrismaService) {}

  @Query(() => ApiInfo)
  apiInfo(): Promise<ApiInfo> {
    return this.prisma.labInfo.findUniqueOrThrow({
      where: { id: "autospace" },
      select: { name: true },
    });
  }
}
