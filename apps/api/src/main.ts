import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    abortOnError: false,
    rawBody: true,
  });
  app.enableShutdownHooks();

  const config = app.get(ConfigService);
  await app.listen(config.getOrThrow<number>("PORT"), "127.0.0.1");
}

void bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Startup failed.";
  new Logger("Bootstrap").error(message);
  process.exitCode = 1;
});
