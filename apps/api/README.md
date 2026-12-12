# Autospace Lab API

第一课涵盖 NestJS 启动、Prisma 与 PostgreSQL 连接、GraphQL code-first 查询。REST 健康检查和 GraphQL Resolver 共用一个 `PrismaService`。初始迁移建好 `lab_info` 表并写入一条演示记录，`apiInfo` 会从数据库读取这条记录。

第二课增加注册、登录和角色授权。REST 与 GraphQL 共用一个 `AuthGuard`，每次验证 Bearer JWT 后从数据库读取账号当前角色。

第三课增加公司和成员关系。经理创建公司时自动绑定自己的账号，查询公司与成员时按当前账号的归属过滤。

## 本地启动

需要 Node.js 24、pnpm 12.3.4 和 Docker Compose。以下命令均在 monorepo 根目录执行。首次创建本地环境文件时使用模板，已有文件则直接补齐第二课配置。

```sh
test -e apps/api/.env || cp apps/api/.env.example apps/api/.env
```

在 `apps/api/.env` 设置 `AUTH_JWT_SECRET` 和 `AUTH_SEED_PASSWORD`。JWT 签名密钥至少 32 字节，可用 `openssl rand -hex 32` 生成。种子账号共用本地演示密码，密码至少 12 个字符，最多 72 个 UTF-8 字节。

API 依赖通过根目录的 `pnpm-lock.yaml` 安装。先生成 Prisma Client、应用迁移和构建 API，再运行种子脚本与启动命令。

```sh
pnpm install --frozen-lockfile
docker compose -f apps/api/compose.yml up -d --wait
pnpm --filter @autospace/api db:generate
pnpm --filter @autospace/api db:migrate
pnpm --filter @autospace/api build
pnpm --filter @autospace/api db:seed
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

## 第二课验收

公开注册创建 `customer`。种子脚本从 `AUTH_SEED_PASSWORD` 为本地演示账号设置初始密码，分别计算密码哈希。重复执行会保留现有账号和密码。如果种子邮箱已存在且角色不符，整次种子事务回滚。

| 演示账号 | 邮箱 | 角色 |
| --- | --- | --- |
| Aria Patel | `aria@autospace.test` | `manager` |
| Jules Rivera | `jules@autospace.test` | `valet` |
| Mina Ito | `mina@autospace.test` | `admin` |

保留 API 进程，另开终端执行。顾客注册用单独的本地演示密码。以下命令将登录令牌保存在当前终端的变量里。

```sh
api=http://127.0.0.1:3118

curl -si "$api/auth/register" -H 'Content-Type: application/json' \
  --data '{"name":"Maya","email":"maya@autospace.test","password":"AutospaceCustomerDemo!"}'

login() {
  LESSON_EMAIL="$1" LESSON_PASSWORD="$2" node -p \
    'JSON.stringify({email: process.env.LESSON_EMAIL, password: process.env.LESSON_PASSWORD})' |
    curl -fsS "$api/auth/login" -H 'Content-Type: application/json' --data-binary @- |
    node -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).accessToken'
}

customer_token=$(login maya@autospace.test 'AutospaceCustomerDemo!')
seed_password=$(node --env-file=apps/api/.env -p 'process.env.AUTH_SEED_PASSWORD')
admin_token=$(login mina@autospace.test "$seed_password")

curl -si "$api/auth/me" -H "Authorization: Bearer $customer_token"
curl -si "$api/graphql" -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $customer_token" \
  --data '{"query":"{ me { id name email role } }"}'

curl -si "$api/graphql" -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $customer_token" --data '{"query":"{ adminMe { role } }"}'
curl -si "$api/graphql" -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $admin_token" --data '{"query":"{ adminMe { role } }"}'
```

顾客注册返回 `201`，登录返回 `200`。REST 和 GraphQL 的 `me` 返回同一用户的 `id`、`name`、`email` 和 `role`。顾客查询 `adminMe` 得到 `FORBIDDEN`，管理员得到 `{"data":{"adminMe":{"role":"admin"}}}`。

用以下请求验证公开注册的角色限制与错误密码。令牌有效期为 15 分钟，过期后使用同一个 `customer_token` 复测两个 `me` 入口。

```sh
curl -si "$api/auth/register" -H 'Content-Type: application/json' \
  --data '{"name":"Role Test","email":"role-test@autospace.test","password":"AutospaceCustomerDemo!","role":"admin"}'
curl -si "$api/auth/login" -H 'Content-Type: application/json' \
  --data '{"email":"maya@autospace.test","password":"IncorrectDemoPassword!"}'
curl -si "$api/auth/me"
```

公开注册携带 `role` 返回 `400`，重复注册同一邮箱返回 `409`，错误密码及缺失、无效或过期令牌返回 REST `401`。GraphQL 响应中的身份错误和权限错误分别为 `errors[].extensions.code` 的 `UNAUTHENTICATED` 和 `FORBIDDEN`，此时 HTTP 状态仍可为 `200`。

## 第三课验收

启动步骤里的 `db:seed` 会创建两家演示公司并建立成员关系。重复执行 Seed 保留已有账号密码和归属。已归属其他公司的演示账号会使本次 Seed 整体回滚。

| 演示账号 | 邮箱 | 角色 | 初始归属 |
| --- | --- | --- | --- |
| Aria Patel | `aria@autospace.test` | `manager` | Harbor Parking Co. |
| Jules Rivera | `jules@autospace.test` | `valet` | Harbor Parking Co. |
| Drew Wilson | `drew@autospace.test` | `manager` | Civic Garage Group |
| Sam Reed | `sam@autospace.test` | `valet` | Civic Garage Group |
| Nina Park | `nina@autospace.test` | `manager` | 暂无归属 |
| Mina Ito | `mina@autospace.test` | `admin` | 暂无归属 |

### 公司归属与角色权限

保留 API 进程，从仓库根目录另开终端，在新建并完成 Seed 的本地演示数据库上执行。Aria 和 Drew 用 `myCompany` 查看各自公司的成员，再交换公司 ID 查询。Nina 的 `myCompany` 此时返回 `null`。

```sh
api=http://127.0.0.1:3118

login_demo() {
  LESSON_EMAIL="$1" node --env-file=apps/api/.env -p \
    'JSON.stringify({email:process.env.LESSON_EMAIL,password:process.env.AUTH_SEED_PASSWORD})' |
    curl -fsS "$api/auth/login" -H 'Content-Type: application/json' --data-binary @- |
    node -p 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).accessToken'
}

gql() {
  curl -sS "$api/graphql" -H 'Content-Type: application/json' \
    -H "Authorization: Bearer $1" --data "$2" -w '\n'
}

company_payload() {
  node -p 'JSON.stringify({
    query:"query ($id: ID!) { company(id: $id) { id name members { id name role } } }",
    variables:{id:process.argv[1]}
  })' "$1"
}

aria_token=$(login_demo aria@autospace.test)
drew_token=$(login_demo drew@autospace.test)
nina_token=$(login_demo nina@autospace.test)
jules_token=$(login_demo jules@autospace.test)
my_company='{"query":"{ myCompany { id name members { id name role } } }"}'

aria_company=$(gql "$aria_token" "$my_company")
drew_company=$(gql "$drew_token" "$my_company")
printf '%s\n' "$aria_company" "$drew_company"
aria_id=$(printf '%s' "$aria_company" | node -p 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).data.myCompany.id')
drew_id=$(printf '%s' "$drew_company" | node -p 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).data.myCompany.id')

gql "$aria_token" "$(company_payload "$drew_id")"
gql "$drew_token" "$(company_payload "$aria_id")"
gql "$nina_token" "$my_company"

gql "$jules_token" \
  '{"query":"mutation { createCompany(input:{name:\"Forbidden Co.\"}) { id } }"}'
gql "$nina_token" \
  '{"query":"mutation { createCompany(input:{name:\"Wrong Owner\",managerId:\"some-user\"}) { id } }"}'
```

交换公司 ID 和查询不存在的公司 ID 都返回 `data.company: null`。只有经理角色能调用本课的三个接口。Jules 的创建请求返回 `FORBIDDEN`。创建输入只声明 `name`，发送 `managerId` 会得到 `GRAPHQL_VALIDATION_FAILED`。GraphQL 错误码位于 `errors[].extensions.code`。

### 并发创建与回滚

趁 Nina 仍无公司，在同一终端发起两次创建。成功的一笔会同时写入公司记录和 Nina 的成员关系，另一笔返回 `CONFLICT`。再查 `myCompany` 确认归属和成员。

```sh
result_dir=$(mktemp -d)
gql "$nina_token" \
  '{"query":"mutation { createCompany(input:{name:\"Nina Parking A\"}) { id name members { id name role } } }"}' \
  > "$result_dir/first.json" &
first=$!
gql "$nina_token" \
  '{"query":"mutation { createCompany(input:{name:\"Nina Parking B\"}) { id name members { id name role } } }"}' \
  > "$result_dir/second.json" &
second=$!
wait "$first"
wait "$second"
cat "$result_dir/first.json" "$result_dir/second.json"
rm "$result_dir/first.json" "$result_dir/second.json"
rmdir "$result_dir"

gql "$nina_token" "$my_company"

docker compose -f apps/api/compose.yml exec -T db \
  psql -U autospace -d autospace -Atc '
    SELECT
      (SELECT count(*) FROM companies),
      (SELECT count(*) FROM company_memberships),
      (SELECT count(*) FROM companies AS c
       WHERE NOT EXISTS (
         SELECT 1 FROM company_memberships AS m WHERE m.company_id = c.id
       ));'
```

在只有种子数据的新库上，预期结果为 `3|5|0`，即三家公司、五条成员关系和零家无成员公司。已经有归属的经理再次创建公司，也会收到 `CONFLICT`。

## Next.js 接入顺序

当前前端使用可写的本地 Mock。后续从 Web 的 [ParkingAdapter](../web/src/lib/parking/adapter.ts) 和 [共享类型](../../packages/types/src/index.ts) 对接 NestJS。

1. 先实现真实会话和公司成员权限，服务端从会话解析操作者。
2. 接入公司、车库、车位和可用量查询。保持车库、车型和时段的页面输入契约。
3. 接入报价、结账和预约。用 PostgreSQL 验证时段冲突和事务一致性，再接真实支付。
4. 接入入场、出场、代客任务、时间线和车库核验。状态变化和事件记录使用同一事务。
5. 按模块增加 HTTP Adapter，并用真实后端重复 [浏览器验收](../../README.md#浏览器验收)。
