import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { GqlContextType, GqlExecutionContext } from "@nestjs/graphql";
import type { UserRole } from "../generated/prisma/client";
import type { CurrentUser } from "./current-user.model";

type AuthRequest = {
  headers: { authorization?: string };
  user?: CurrentUser;
};

export function getAuthRequest(context: ExecutionContext): AuthRequest {
  if (context.getType<GqlContextType>() === "graphql") {
    return GqlExecutionContext.create(context).getContext<{
      req: AuthRequest;
    }>().req;
  }
  return context.switchToHttp().getRequest<AuthRequest>();
}

export const Roles = Reflector.createDecorator<readonly UserRole[]>();

export const GetUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CurrentUser => {
    const user = getAuthRequest(context).user;
    if (!user) throw new UnauthorizedException("Sign in first.");
    return user;
  },
);
