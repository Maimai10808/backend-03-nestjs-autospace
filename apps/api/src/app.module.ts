import { ApolloDriver, type ApolloDriverConfig } from "@nestjs/apollo";
import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { GraphQLModule } from "@nestjs/graphql";
import { AuthModule } from "./auth/auth.module";
import { BookingsModule } from "./bookings/bookings.module";
import { CompaniesModule } from "./companies/companies.module";
import { ApiInfoResolver } from "./api-info.resolver";
import { GarageSearchModule } from "./garage-search/garage-search.module";
import { GaragesModule } from "./garages/garages.module";
import { HealthController } from "./health.controller";
import { PrismaModule } from "./prisma/prisma.module";
import { StripeModule } from "./stripe/stripe.module";
import { validateEnv } from "./platform/environment";
import { formatGraphQLError } from "./platform/errors";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    PrismaModule,
    AuthModule,
    CompaniesModule,
    GaragesModule,
    GarageSearchModule,
    BookingsModule,
    StripeModule,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        path: "/graphql",
        autoSchemaFile: true,
        playground: false,
        introspection: config.getOrThrow("NODE_ENV") !== "production",
        includeStacktraceInErrorResponses: false,
        context: ({ req }: { req: unknown }) => ({ req }),
        formatError: formatGraphQLError,
      }),
    }),
  ],
  controllers: [HealthController],
  providers: [ApiInfoResolver],
})
export class AppModule {}
