import {
  ApiTags,
  ApiBody,
  ApiCreatedResponse,
  ApiConflictResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
  ApiBearerAuth,
  ApiBadRequestResponse,
} from "@nestjs/swagger";
import { user, credentials, failure } from "../platform/swagger";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from "@nestjs/common";
import { GetUser } from "./auth-context";
import { AuthGuard } from "./auth.guard";
import { parseLogin, parseRegistration } from "./auth.input";
import { AuthService } from "./auth.service";
import { CurrentUser } from "./current-user.model";

@ApiTags("Authentication")
@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("register")
  @ApiBody({
    schema: {
      ...credentials,
      required: ["name", "email", "password"],
      properties: {
        ...credentials.properties,
        name: { type: "string", minLength: 1, maxLength: 80 },
      },
    },
  })
  @ApiCreatedResponse({ schema: user, description: "New customer account" })
  @ApiBadRequestResponse({ schema: failure })
  @ApiConflictResponse({ schema: failure })
  register(@Body() body: unknown) {
    return this.auth.register(parseRegistration(body));
  }

  @Post("login")
  @ApiBody({ schema: credentials })
  @ApiOkResponse({
    schema: {
      type: "object",
      required: ["accessToken"],
      properties: {
        accessToken: {
          type: "string",
          description: "Bearer JWT valid for 15 minutes",
        },
      },
    },
  })
  @ApiBadRequestResponse({ schema: failure })
  @ApiUnauthorizedResponse({ schema: failure })
  @HttpCode(200)
  login(@Body() body: unknown) {
    return this.auth.login(parseLogin(body));
  }

  @Get("me")
  @ApiBearerAuth()
  @ApiOkResponse({ schema: user })
  @ApiUnauthorizedResponse({ schema: failure })
  @UseGuards(AuthGuard)
  me(@GetUser() user: CurrentUser): CurrentUser {
    return user;
  }
}
