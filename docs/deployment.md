# Autospace Lab · 第十二课部署与恢复

这是单机生产构建的部署和演练手册。应用使用 Linux 容器，Web 经服务端访问 NestJS，数据库留在 Compose 网络内。公开域名、TLS 证书和 Stripe 正式收款不在仓库内。本地演练验证容器、真实 PostgreSQL、迁移和进程之间的通信。

## 1. 先看启动顺序

```text
PostgreSQL 17 ── ready ──► migrate ── exit 0 ──► API ── ready ──► Web
                           │                      ▲               │
                           └── seed（显式演示）     └── http://api:3118
```

- [Dockerfile](../Dockerfile) 使用 Node.js 24、pnpm 12.3.4 和根锁文件。API 与 Web 的运行镜像只安装生产依赖，使用 node 用户。迁移镜像携带 Prisma CLI 和目标 Linux 架构的 schema engine。Prisma Client 在构建时生成，实际数据库连接仅在运行时注入。
- [部署 Compose](../compose.deploy.yaml) 默认项目名为 `autospace-deploy`，与 [课程开发库](../apps/api/compose.yml) 使用不同的卷和网络。API 和 Web 端口仅发布到宿主机回环地址，PostgreSQL 不发布端口。开发服务器仍在运行时，可在部署环境文件里另选 `API_HOST_PORT` 和 `WEB_HOST_PORT`。
- [初始化 SQL](../deploy/init-db.sql) 在空数据卷首次启动时创建两个非超级用户和 `btree_gist`。`autospace_migrator` 拥有数据库，独立执行 `prisma migrate deploy` 和[业务表授权](../deploy/grants.sql)。`autospace_app` 供 API 和种子程序使用，不能建表或改写迁移历史。新增业务表时同步检查授权文件。
- [启动依赖](https://docs.docker.com/compose/how-tos/startup-order/)通过 `service_healthy` 和 `service_completed_successfully` 声明。迁移失败会阻止本轮 API 启动。就绪探针不能代替迁移检查或业务验收。

## 2. 在本机复现

在仓库根目录执行。需要 Docker Engine、Compose v2 或更新版本和 Node.js 24。首次构建需要拉取基础镜像、npm 包与 Prisma Linux 引擎。不要将已有开发库挂到这份 Compose 上。

以下命令按[模板](../deploy.env.example)生成独立随机值，使用排他创建，已有文件会原样保留。HTTP 演练只对本机关闭 Secure Cookie。正式环境保持开启。

```sh
node --input-type=module <<'JS'
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
let env = readFileSync("deploy.env.example", "utf8");
for (const name of [
  "POSTGRES_PASSWORD", "MIGRATOR_PASSWORD", "APP_PASSWORD",
  "AUTH_JWT_SECRET", "VALET_CODE_SECRET", "AUTH_SEED_PASSWORD",
]) {
  env = env.replace(name + "=\n", name + "=" + randomBytes(32).toString("hex") + "\n");
}
env = env.replace("AUTOSPACE_COOKIE_SECURE=true", "AUTOSPACE_COOKIE_SECURE=false");
writeFileSync(".env.deploy", env, { flag: "wx", mode: 0o600 });
JS

autospace_compose() {
  docker compose --env-file .env.deploy -f compose.deploy.yaml "$@"
}

autospace_compose config --quiet
autospace_compose build migrate api web
autospace_compose up -d --no-build --wait --wait-timeout 120 api web
autospace_compose ps -a
autospace_compose logs --tail 25 migrate
```

Docker Compose 的同名宿主环境变量会影响插值。执行前确认终端没有遗留的开发凭据或项目名覆盖。完整 `config` 输出会展开密钥，排查时使用 `config --quiet`。`.env.deploy` 由 Git 忽略，[构建上下文](../.dockerignore)也只纳入必要源码和清单。

### 可选的本地演示账号

仅在隔离演示库执行下面这一步。它会建立运营账号和演示公司的归属，不创建车库或预约。正式环境须独立配置运营账号，避免共用演示口令。

```sh
autospace_compose run --rm --no-deps seed
```

登录 [Web](http://127.0.0.1:3208/login) 时，演示密码取 `.env.deploy` 内的 `AUTH_SEED_PASSWORD`。用 `aria@autospace.test` 创建车库，用 `mina@autospace.test` 上架车库。顾客从 Web 注册，使用 `jules@autospace.test` 演练代泊。重复 seed 保留已经存在的账号口令与归属。

### 启动后检查

以下命令使用默认宿主机端口。部署环境文件中改过端口时同步替换。

```sh
curl -fsS http://127.0.0.1:3118/health/live
curl -fsS http://127.0.0.1:3118/health/ready
curl -fsS -o /dev/null http://127.0.0.1:3208/login
curl -fsS http://127.0.0.1:3118/graphql -H 'Content-Type: application/json' \
  --data '{"query":"{ garageAreas }"}'
autospace_compose exec -T db psql -U postgres -d autospace \
  -c 'SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY started_at;'
autospace_compose logs --tail 30 api web
```

健康检查应返回 `{"status":"ok"}`。空库的区域列表应为 `[]`。GraphQL 返回 HTTP 200 时仍需检查响应中的 `errors`。通过 `X-Request-Id` 与 API 结构化日志的 `requestId` 对照。生产默认关闭 Swagger 和 GraphQL introspection，契约检查请在开发或隔离测试环境运行。

## 3. 切换到受控环境

| 配置或边界 | 部署要求 |
| --- | --- |
| 发布版本 | 每次发布用一个新的 `RELEASE_TAG`，建议提交 SHA。保留旧版本的三份镜像。跨主机发布时使用一致的不可变镜像，避免各副本单独构建。 |
| 网络 | 在宿主机[反向代理](https://nextjs.org/docs/app/guides/self-hosting#reverse-proxy)上终止 TLS，公开流量默认只代理到 `127.0.0.1:3208`。保留真实域名、Host、转发协议，确认 Server Actions 的 Origin 校验和 HTTPS 重定向。配置限流、请求体限制与访问日志脱敏。 |
| Cookie 与身份 | 将 `AUTOSPACE_COOKIE_SECURE` 设为 `true`。Web 仅持有访问 Cookie 与服务端 API 地址。`AUTH_JWT_SECRET` 和 `VALET_CODE_SECRET` 分别注入 API，独立随机生成并至少 32 字节。轮换 JWT 密钥会使已有 JWT 失效，代泊密钥轮换会改变未完成任务的交接码。 |
| PostgreSQL | 模板内数据库密码直接拼入连接字符串，应使用高熵十六进制值。DB 首次初始化后，仅修改环境文件不会修改库内角色口令。正式轮换须同时更新数据库角色和服务配置。生产密钥由部署平台注入，限制宿主机与 Docker 管理权限。 |
| CORS 与文档 | 通过 Next 服务端请求时让 `CORS_ORIGINS` 留空。确有浏览器直连需求时只允许指定的完整域名与协议。`SWAGGER_ENABLED=false` 保持关闭，内部调试才明确启用。 |
| 结账模式 | `STRIPE_MODE=off` 直接预约且不收款。`test` 仅接 Stripe 沙盒。Compose 用同一个值设置 Web 的 `AUTOSPACE_CHECKOUT_MODE`。生产进程拒绝 `mock`。当前系统不能作为真实收款系统上线。 |

Stripe 沙盒需给 API 配置 `STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET`，并把 `STRIPE_SUCCESS_URL` 和 `STRIPE_CANCEL_URL` 都指向真实 Web 域名下的 `https://parking.example.com/checkout/{CHECKOUT_ID}`。仅将 `POST /stripe/webhook` 定向转发到 API，按 [Stripe 验签规范](https://docs.stripe.com/webhooks/signature) 保留原始请求体和 `Stripe-Signature`。顾客返回页面后读取服务端状态，签名事件负责确认或释放车位。公开前还需完成沙盒回调、证书、运营账号和备份恢复验收。

## 4. 发布、备份和回滚

1. 先运行 [API 验收](../apps/api/README.md) 与 Web 联调。区分迁移兼容性，优先先加字段并兼容旧读写，再在后续版本清理。将旧版 `RELEASE_TAG`、配置版本和备份位置写入发布记录。
2. 在托管主机加密目录运行备份，并将备份复制到异机。备份包含用户、订单等业务数据，禁止放入代码目录。以下示例保存在私有临时目录，实际环境需要另行持久保存。

```sh
umask 077
backup_dir=$(mktemp -d)
autospace_compose exec -T db pg_dump -Fc -U postgres -d autospace > "$backup_dir/autospace.dump"
autospace_compose exec -T db pg_restore --list < "$backup_dir/autospace.dump" | head
```

3. 调整 `RELEASE_TAG`，构建镜像。生产发布宜在维护窗口先暂停写入，再用 `autospace_compose run --rm --no-deps migrate` 单独确认迁移成功。此命令要求数据库已就绪。随后执行 `autospace_compose up -d --no-build --wait api web`，重复迁移应显示没有待执行项。检查业务读写、账号隔离与日志。
4. 只有确认旧代码兼容当前数据库后，才将 `RELEASE_TAG` 恢复到已保留的旧标签并执行 `autospace_compose up -d --no-build --no-deps --wait api web`。迁移历史不会随镜像回退。对不兼容变更先停止写入并评估向前修复，恢复备份可能丢失备份后的新订单。
5. 可用以下步骤在独立库演练[从自定义格式备份恢复](https://www.postgresql.org/docs/17/backup-dump.html)。目标库名必须尚未使用，失败时停止并排查。恢复到其他主机前先准备相同角色和扩展。核对迁移、用户、预约数量和最近的状态时间线后，再审批是否切换连接。

```sh
autospace_compose exec -T db createdb -U postgres -O autospace_migrator autospace_restore
autospace_compose exec -T db pg_restore --exit-on-error -U postgres -d autospace_restore \
  < "$backup_dir/autospace.dump"
autospace_compose exec -T db psql -U postgres -d autospace_restore \
  -c 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;
      SELECT count(*) FROM users;
      SELECT count(*) FROM bookings;'
```

结束本机演练可执行 `autospace_compose down`。命名卷会保留，下一次启动继续使用原数据库。禁止对需要保留的业务库追加 `-v` 或执行 `prisma migrate reset`。
