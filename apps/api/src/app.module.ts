import { ApolloDriver, type ApolloDriverConfig } from "@nestjs/apollo";
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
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
import { stripeEnv } from "./stripe/stripe.config";

function validateEnv(env: Record<string, unknown>) {
  const port = Number(env.PORT ?? 3118);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const databaseUrl = env.DATABASE_URL;
  const parsedUrl =
    typeof databaseUrl === "string" ? URL.parse(databaseUrl) : null;
  if (
    !parsedUrl ||
    !["postgresql:", "postgres:"].includes(parsedUrl.protocol) ||
    !parsedUrl.hostname ||
    parsedUrl.pathname.length < 2
  ) {
    throw new Error(
      "DATABASE_URL must be a PostgreSQL URL with a database name.",
    );
  }

  const jwtSecret = env.AUTH_JWT_SECRET;
  if (
    typeof jwtSecret !== "string" ||
    Buffer.byteLength(jwtSecret.trim()) < 32
  ) {
    throw new Error("AUTH_JWT_SECRET must contain at least 32 bytes.");
  }

  const codeSecret = env.VALET_CODE_SECRET;
  if (
    typeof codeSecret !== "string" ||
    Buffer.byteLength(codeSecret.trim()) < 32 ||
    codeSecret.trim() === jwtSecret.trim()
  ) {
    throw new Error(
      "Set an independent VALET_CODE_SECRET of at least 32 bytes.",
    );
  }

  return {
    ...env,
    PORT: port,
    DATABASE_URL: databaseUrl,
    AUTH_JWT_SECRET: jwtSecret,
    ...stripeEnv(env, port),
  };
}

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
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      path: "/graphql",
      autoSchemaFile: true,
      playground: false,
      includeStacktraceInErrorResponses: false,
      context: ({ req }: { req: unknown }) => ({ req }),
      formatError: (error) => {
        const status = error.extensions?.status;
        if (status === 404 || status === 409) {
          const code = status === 404 ? "NOT_FOUND" : "CONFLICT";
          return { ...error, extensions: { ...error.extensions, code } };
        }
        if (error.extensions?.code === "INTERNAL_SERVER_ERROR") {
          return {
            ...error,
            message: "Internal server error.",
            extensions: { code: "INTERNAL_SERVER_ERROR" },
          };
        }
        return error;
      },
    }),
  ],
  controllers: [HealthController],
  providers: [ApiInfoResolver],
})
export class AppModule {}
