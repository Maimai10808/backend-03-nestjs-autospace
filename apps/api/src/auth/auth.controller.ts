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

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("register")
  register(@Body() body: unknown) {
    return this.auth.register(parseRegistration(body));
  }

  @Post("login")
  @HttpCode(200)
  login(@Body() body: unknown) {
    return this.auth.login(parseLogin(body));
  }

  @Get("me")
  @UseGuards(AuthGuard)
  me(@GetUser() user: CurrentUser): CurrentUser {
    return user;
  }
}
