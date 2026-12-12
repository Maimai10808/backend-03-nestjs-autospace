import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Logger } from "@nestjs/common";

export type ApiRequest = IncomingMessage & {
  requestId: string;
  errorCode?: string;
  route?: { path?: string };
};

const logger = new Logger("HTTP");

export function logRequest(
  req: ApiRequest,
  res: ServerResponse,
  next: () => void,
) {
  const start = performance.now();
  // Express 挂载 Apollo 后可能重写 req.url，在进入路由前只记录是否匹配。
  const graphql = req.url?.split("?")[0] === "/graphql";
  req.requestId = randomUUID();
  res.setHeader("X-Request-Id", req.requestId);
  res.setHeader("Cache-Control", "no-store");
  res.on("finish", () => {
    // 只记录框架注册的路由模板，排除真实 URL、请求头、参数和正文。
    const event = {
      requestId: req.requestId,
      method: req.method,
      route: graphql ? "/graphql" : (req.route?.path ?? "unmatched"),
      statusCode: res.statusCode,
      errorCode: req.errorCode,
      durationMs: Math.round(performance.now() - start),
    };
    if (res.statusCode >= 500 || req.errorCode === "INTERNAL_SERVER_ERROR")
      logger.error(event);
    else if (res.statusCode >= 400 || req.errorCode) logger.warn(event);
    else logger.log(event);
  });
  next();
}
