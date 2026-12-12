import {
  ApiTags,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
} from "@nestjs/swagger";
import { failure, health } from "./platform/swagger";
import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { PrismaService } from "./prisma/prisma.service";

@ApiTags("Health")
@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("live")
  @ApiOkResponse({ schema: health, description: "HTTP process is alive." })
  live() {
    return { status: "ok" };
  }

  @Get("ready")
  @ApiOkResponse({ schema: health, description: "PostgreSQL ping succeeded." })
  @ApiServiceUnavailableResponse({ schema: failure })
  async ready() {
    try {
      await this.prisma.ping();
      return { status: "ok" };
    } catch {
      throw new ServiceUnavailableException("PostgreSQL is unavailable.");
    }
  }
}
