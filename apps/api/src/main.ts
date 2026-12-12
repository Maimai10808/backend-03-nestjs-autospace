import "reflect-metadata";
import { ConsoleLogger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { ApiExceptionFilter } from "./platform/errors";
import { logRequest } from "./platform/request-log";
import { setupSwagger } from "./platform/swagger";

const logger = new ConsoleLogger({ json: true, colors: false });

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    abortOnError: false,
    rawBody: true,
    logger,
  });
  app.enableShutdownHooks();
  app.use(logRequest);
  app.useGlobalFilters(new ApiExceptionFilter());

  const config = app.get(ConfigService);
  const origins = config.getOrThrow<string[]>("CORS_ORIGINS");
  if (origins.length) {
    app.enableCors({
      origin: origins,
      methods: ["GET", "POST"],
      allowedHeaders: ["Authorization", "Content-Type"],
      exposedHeaders: ["X-Request-Id"],
    });
  }
  if (config.getOrThrow<boolean>("SWAGGER_ENABLED")) setupSwagger(app);
  try {
    await app.listen(
      config.getOrThrow<number>("PORT"),
      config.getOrThrow<string>("HOST"),
    );
  } catch (error) {
    await app.close();
    throw error;
  }
}

void bootstrap().catch(() => {
  logger.error(
    "Startup failed. Check configuration, database and listener.",
    "Bootstrap",
  );
  process.exitCode = 1;
});
