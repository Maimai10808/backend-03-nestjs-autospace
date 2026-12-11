import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { z } from "zod";
import { getAuthRequest, Roles } from "./auth-context";
import { AuthService } from "./auth.service";

const claimsSchema = z.object({ sub: z.uuid(), exp: z.number().int() });

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = getAuthRequest(context);
    const token = /^Bearer +([^\s]+)$/i.exec(
      request.headers.authorization ?? "",
    )?.[1];
    if (!token) throw new UnauthorizedException("Sign in first.");

    let payload: unknown;
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException("Invalid or expired access token.");
    }

    const claims = claimsSchema.safeParse(payload);
    if (!claims.success)
      throw new UnauthorizedException("Invalid access token.");

    const user = await this.auth.findCurrentUser(claims.data.sub);
    if (!user) throw new UnauthorizedException("Account is unavailable.");

    const roles = this.reflector.getAllAndOverride(Roles, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (roles && !roles.includes(user.role)) {
      throw new ForbiddenException("Your role cannot access this operation.");
    }

    request.user = user;
    return true;
  }
}
