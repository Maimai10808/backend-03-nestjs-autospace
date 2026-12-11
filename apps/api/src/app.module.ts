import { ApolloDriver, type ApolloDriverConfig } from "@nestjs/apollo";
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { GraphQLModule } from "@nestjs/graphql";
import { ApiInfoResolver } from "./api-info.resolver";
import { HealthController } from "./health.controller";
import { PrismaModule } from "./prisma/prisma.module";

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

  return { ...env, PORT: port, DATABASE_URL: databaseUrl };
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    PrismaModule,
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      path: "/graphql",
      autoSchemaFile: true,
      playground: false,
    }),
  ],
  controllers: [HealthController],
  providers: [ApiInfoResolver],
})
export class AppModule {}
