# Autospace Lab API

第一课涵盖 NestJS 启动、Prisma 与 PostgreSQL 连接、GraphQL code-first 查询。REST 健康检查和 GraphQL Resolver 共用一个 `PrismaService`。初始迁移建好 `lab_info` 表并写入一条演示记录，`apiInfo` 会从数据库读取这条记录。

## 本地启动

需要 Node.js 24、pnpm 12.3.4 和 Docker Compose。首次运行时，在 monorepo 根目录执行以下命令。API 依赖通过根目录的 `pnpm-lock.yaml` 安装。

```sh
pnpm install --frozen-lockfile
cp apps/api/.env.example apps/api/.env
docker compose -f apps/api/compose.yml up -d --wait
pnpm --filter @autospace/api db:generate
pnpm --filter @autospace/api db:migrate
pnpm --filter @autospace/api build
pnpm --filter @autospace/api start
```

API 监听 `127.0.0.1:3118`，本地 PostgreSQL 映射到 `127.0.0.1:55438`。`db:generate` 生成 Prisma Client，`db:migrate` 应用项目中的 SQL 迁移。修改 API 源码后先重新构建，再启动编译产物。

## 第一课验收

保留 API 进程，另开终端，在 monorepo 根目录执行。

```sh
curl -fsS http://127.0.0.1:3118/health/live
curl -fsS http://127.0.0.1:3118/health/ready
curl -fsS http://127.0.0.1:3118/graphql \
  -H 'Content-Type: application/json' \
  --data '{"query":"{ apiInfo { name } }"}'
pnpm --filter @autospace/api exec prisma migrate status
```

两个健康检查返回 `{"status":"ok"}`。GraphQL 返回 `{"data":{"apiInfo":{"name":"Autospace Lab"}}}`。迁移状态应显示数据库 schema 已是最新。

启动阶段会执行 `SELECT 1`，如果数据库不可用，API 会退出。运行中的数据库故障可以通过以下步骤验证。停库时 `/health/live` 返回 `200`，`/health/ready` 返回 `503`。数据库恢复后，`/health/ready` 恢复为 `200`，GraphQL 也可以继续查询。

```sh
docker compose -f apps/api/compose.yml stop db
curl -si http://127.0.0.1:3118/health/live
curl -si http://127.0.0.1:3118/health/ready
docker compose -f apps/api/compose.yml up -d --wait
curl -si http://127.0.0.1:3118/health/ready
```

## Next.js 接入顺序

当前前端使用可写的本地 Mock。后续从 Web 的 [ParkingAdapter](../web/src/lib/parking/adapter.ts) 和 [共享类型](../../packages/types/src/index.ts) 对接 NestJS。

1. 先实现真实会话和公司成员权限，服务端从会话解析操作者。
2. 接入公司、车库、车位和可用量查询。保持车库、车型和时段的页面输入契约。
3. 接入报价、结账和预约。用 PostgreSQL 验证时段冲突和事务一致性，再接真实支付。
4. 接入入场、出场、代客任务、时间线和车库核验。状态变化和事件记录使用同一事务。
5. 按模块增加 HTTP Adapter，并用真实后端重复 [浏览器验收](../../README.md#浏览器验收)。
