import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
import { GqlArgumentsHost, type GqlContextType } from "@nestjs/graphql";
import { GraphQLError, type GraphQLFormattedError } from "graphql";
import type { ServerResponse } from "node:http";
import type { ApiRequest } from "./request-log";

const codes: Record<number, string> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  413: "PAYLOAD_TOO_LARGE",
  503: "SERVICE_UNAVAILABLE",
};

function failure(error: unknown, req: ApiRequest) {
  const http = error instanceof HttpException ? error : null;
  const overLimit =
    error instanceof Error &&
    "type" in error &&
    error.type === "entity.too.large";
  const statusCode = http?.getStatus() ?? (overLimit ? 413 : 500);
  const code = codes[statusCode] ?? "INTERNAL_SERVER_ERROR";
  req.errorCode = code;
  // 框架对未匹配的路由和无效 JSON 可能回显 URL 或正文片段。
  let message: string | string[] = "Internal server error.";
  if (statusCode === 413) message = "Request body too large.";
  if (statusCode === 503) message = "Service temporarily unavailable.";
  if (http && statusCode < 500) {
    const body = http.getResponse();
    const detail =
      typeof body === "object" && "message" in body
        ? body.message
        : http.message;
    if (!req.route && statusCode === 404) message = "Route not found.";
    else if (!req.route && statusCode === 400) message = "Invalid request.";
    else if (
      typeof detail === "string" ||
      (Array.isArray(detail) && detail.every((v) => typeof v === "string"))
    )
      message = detail;
  }
  return { statusCode, code, message, requestId: req.requestId };
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    if (host.getType<GqlContextType>() === "graphql") {
      const { req } = GqlArgumentsHost.create(host).getContext<{
        req: ApiRequest;
      }>();
      const { code, message, requestId } = failure(error, req);
      return new GraphQLError(
        Array.isArray(message) ? message.join("; ") : message,
        { extensions: { code, requestId } },
      );
    }
    const http = host.switchToHttp();
    const res = http.getResponse<ServerResponse>();
    if (res.headersSent) return res.end();
    const body = failure(error, http.getRequest<ApiRequest>());
    res.statusCode = body.statusCode;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(body));
  }
}

// 请求解析或字段序列化失败时 Apollo 可能直接生成错误，绕过 Resolver。
export function formatGraphQLError(
  error: GraphQLFormattedError,
): GraphQLFormattedError {
  const { code = "INTERNAL_SERVER_ERROR", requestId } = error.extensions ?? {};
  return {
    message:
      code === "INTERNAL_SERVER_ERROR"
        ? "Internal server error."
        : error.message,
    locations: error.locations,
    path: error.path,
    extensions: { code, requestId },
  };
}
