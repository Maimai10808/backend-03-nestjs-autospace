# Autospace Lab API

第一课涵盖 NestJS 启动、Prisma 与 PostgreSQL 连接、GraphQL code-first 查询。REST 健康检查和 GraphQL Resolver 共用一个 `PrismaService`。初始迁移建好 `lab_info` 表并写入一条演示记录，`apiInfo` 会从数据库读取这条记录。

第二课增加注册、登录和角色授权。REST 与 GraphQL 共用一个 `AuthGuard`，每次验证 Bearer JWT 后从数据库读取账号当前角色。

第三课增加公司和成员关系。经理创建公司时自动绑定自己的账号，查询公司与成员时按当前账号的归属过滤。

第四课增加车库和车位库存。经理可以为所属公司创建车库、地址和首批车位，再给已有车库追加库存。

第五课增加公开车库搜索。按区域、地图范围、车型、价格和时段筛选车库，再按车型返回可用车位数和最低时价。

第六课增加顾客预约。API 选位并计算价格，PostgreSQL 阻止同一车位的预约时段重叠。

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

## 第四课验收 · 车库与车位库存

在仓库根目录执行本地启动步骤。已启动前一课的环境时，先生成 Prisma Client、应用新增迁移、重新构建并重启 API。现有公司和成员关系继续使用第三课的数据。

```sh
pnpm --filter @autospace/api db:generate
pnpm --filter @autospace/api db:migrate
pnpm --filter @autospace/api build
pnpm --filter @autospace/api start
```

| GraphQL 操作 | 行为 |
| --- | --- |
| `createGarage(input: CreateGarageInput!)` | 从登录经理的成员关系取得公司 ID，把车库、地址和首批车位写入同一个事务。 |
| `addSlots(garageId: ID!, batch: SlotBatchInput!)` | 在事务内按车库 ID 和经理的公司归属查找，再批量插入车位，返回最新车库和库存。 |
| `myGarages` | 列出本公司的车库。暂无公司归属的经理得到空列表。 |
| `myGarage(id: ID!)` | 查询本公司的车库详情。跨公司或不存在的 ID 返回 `null`。 |

每批接受 1–100 个车位，创建车库需要 1–20 批。价格用整数美分，长宽高用整数厘米。新车库默认 `verified: false`。错误码取自 `errors[].extensions.code`。 [输入校验](src/garages/garage.input.ts) · [Resolver](src/garages/garages.resolver.ts) · [事务与公司范围](src/garages/garages.service.ts) · [数据库迁移](prisma/migrations/20261212000000_garage_inventory/migration.sql)

### 创建、追加与公司隔离

在另一个终端，从仓库根目录执行第三课「公司归属与角色权限」代码块里的 `api`、`login_demo` 和 `gql` 定义，并重新获取 Aria 和 Drew 的登录令牌。

```sh
aria_token=$(login_demo aria@autospace.test)
drew_token=$(login_demo drew@autospace.test)

created_garage=$(gql "$aria_token" '{
  "query":"mutation ($input: CreateGarageInput!) { createGarage(input: $input) { id companyId name address zone slots { id type hourlyRateCents } } }",
  "variables":{"input":{
    "name":"Harbor Annex","address":"100 Harbor Street","zone":"Harbor",
    "latitude":37.77,"longitude":-122.41,
    "slots":[
      {"type":"CAR","count":2,"hourlyRateCents":875},
      {"type":"BICYCLE","count":1,"hourlyRateCents":125}
    ]
  }}
}')
printf '%s\n' "$created_garage"
garage_id=$(printf '%s' "$created_garage" |
  node -p 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).data.createGarage.id')

append_slots=$(node -p 'JSON.stringify({
  query:"mutation ($id: ID!, $batch: SlotBatchInput!) { addSlots(garageId: $id, batch: $batch) { id slots { id type } } }",
  variables:{id:process.argv[1],batch:{type:"BIKE",count:3,hourlyRateCents:240}}
})' "$garage_id")
garage_by_id=$(node -p 'JSON.stringify({
  query:"query ($id: ID!) { myGarage(id: $id) { id name address slots { id type } } }",
  variables:{id:process.argv[1]}
})' "$garage_id")

gql "$aria_token" "$append_slots"
gql "$aria_token" "$garage_by_id"
gql "$aria_token" '{"query":"{ myGarages { id name } }"}'
gql "$drew_token" "$garage_by_id"
gql "$drew_token" "$append_slots"
```

首次创建应返回地址和 3 个车位。Aria 追加后应得到 6 个车位，原有 3 个车位的 ID 继续存在。Drew 查询 Aria 的车库得到 `data.myGarage: null`，追加返回 `NOT_FOUND`。将追加输入的 `count` 改成 `0` 可复测 `BAD_REQUEST`。用 Jules 或 Mina 的令牌发送同一写请求可复测 `FORBIDDEN`。暂无归属的 Nina 调用 `createGarage` 也会得到 `FORBIDDEN`。

### 事务回滚

回滚验收使用一次性 PostgreSQL。临时在 `slots` 上加一条拒绝特定合法价格的 `CHECK` 约束，以便请求通过 GraphQL 校验、在写入车位时失败。两种写入失败都返回通用的 `INTERNAL_SERVER_ERROR`。失败创建前后分别核对 `garages`、`garage_addresses` 和 `slots` 的记录数，同时按请求中的车库名确认没有残留。失败追加后核对原有车位 ID 和库存一致。清理临时约束后，以相同输入重试可以成功。 [创建与追加事务](src/garages/garages.service.ts)

## 第五课验收 · 车库搜索与车位可用性

从第四课升级时，在仓库根目录重新生成 Prisma Client、应用第五课迁移、构建并重启 API。

```sh
pnpm --filter @autospace/api db:generate
pnpm --filter @autospace/api db:migrate
pnpm --filter @autospace/api build
pnpm --filter @autospace/api start
```

另开终端，在仓库根目录向本地 Compose 演示库导入固定 ID 的搜索数据，再运行验收脚本。演示数据可以重复导入，按需和 `db:seed` 一起使用。

```sh
docker compose -f apps/api/compose.yml exec -T db \
  psql -X -v ON_ERROR_STOP=1 -U autospace -d autospace \
  < apps/api/scripts/search-fixtures.sql
node apps/api/scripts/verify-search.mjs
```

脚本默认请求 `http://127.0.0.1:3118`，可用 `LESSON_API_URL` 指定其他地址。它覆盖区域与地图边界、车型、价格和库存聚合、时段相接、等价的时区偏移、非法输入，以及公开搜索与经理查询的权限边界。

也可以单独发送一条搜索请求。

```sh
curl -fsS http://127.0.0.1:3118/graphql \
  -H 'Content-Type: application/json' --data-binary @- <<'JSON'
{
  "query": "query ($input: GarageSearchInput!) { searchGarages(input: $input) { name availability { type count hourlyRateCents } } }",
  "variables": {
    "input": {
      "zone": "Lesson 5 Harbor",
      "type": "CAR",
      "bounds": { "south": 37.75, "north": 37.8, "west": -122.43, "east": -122.39 },
      "startsAt": "2030-04-08T10:00:00Z",
      "endsAt": "2030-04-08T11:00:00Z"
    }
  }
}
JSON
```

预期 `Lesson 5 Harbor Main` 有 2 个空闲轿车位，最低 1000 美分/小时。改查 11:00–12:00 UTC 时，主车库恢复到 3 个空位，最低 700 美分/小时，附近的 Annex 也会匹配。

时间必须带 `Z` 或 UTC 偏移，预约占用采用 `[startsAt, endsAt)`。搜索复用同一套条件筛选车库并统计可用车位，列表和聚合使用同一个数据库快照。本课的 `Booking` 模型记录已占用的车位和时段，下单时的车位原子分配在预约课验证。 [搜索服务](src/garage-search/garage-search.service.ts) · [演示数据](scripts/search-fixtures.sql) · [验收脚本](scripts/verify-search.mjs)

## 第六课验收 · 创建预约与防止重复预订

从第五课升级时，先应用预约迁移，再生成 Prisma Client、构建和启动 API。命令在仓库根目录执行。

```sh
pnpm --filter @autospace/api db:migrate
pnpm --filter @autospace/api db:generate
pnpm --filter @autospace/api build
pnpm --filter @autospace/api db:seed
pnpm --filter @autospace/api start
```

迁移使用 PostgreSQL `btree_gist` 扩展。第五课中符合区间规则的预约记录会保留并继续占用车位。已有同一车位的重叠预约会使迁移失败，该次迁移中的 SQL 会回滚。 [预约迁移](prisma/migrations/20261212020000_booking_reservations/migration.sql)

顾客登录后可带 Bearer Token 调用 `createBooking(input: CreateBookingInput!)`。输入包含 `garageId`、`type`、`startsAt`、`endsAt`、`vehiclePlate` 和 `phone`。时间必须在未来且带时区，结束必须晚于开始。后端从 JWT 读取顾客身份，选出符合条件的最低价车位，并用成交时价和停车时长计算总价，向上取整到美分。第六课保存预约和首条 `BOOKED` 时间线，支付接入属于后续课程。 [预约 Resolver](src/bookings/bookings.resolver.ts) · [选位与计价](src/bookings/bookings.service.ts)

保留 API 进程，另开终端运行验收脚本。脚本默认请求 `http://127.0.0.1:3118`，可设置 `LESSON_API_URL`。它会在演示库创建测试账号、车库、车位和预约。

```sh
node --env-file=apps/api/.env apps/api/scripts/verify-booking.mjs
```

只在可丢弃的 Compose 演示库中运行数据库级验收。该模式会临时添加并发测试触发器和时间线故障约束，验收后清理测试对象。

```sh
LESSON_DB_CONTAINER=$(docker compose -f apps/api/compose.yml ps -q db) \
  node --env-file=apps/api/.env apps/api/scripts/verify-booking.mjs
```

只有一个车位时，两个顾客争抢重叠时段只会成功一次，另一个请求返回 `CONFLICT`。有备用车位时，数据库级验收会让两个请求都尝试低价车位，再确认其中一个重选备用车位。首条时间线写入失败时，预约也会回滚。 [预约验收脚本](scripts/verify-booking.mjs)

## Next.js 接入顺序

当前前端使用可写的本地 Mock。后续从 Web 的 [ParkingAdapter](../web/src/lib/parking/adapter.ts) 和 [共享类型](../../packages/types/src/index.ts) 对接 NestJS。

1. 先实现真实会话和公司成员权限，服务端从会话解析操作者。
2. 接入公司、车库、车位和可用量查询。保持车库、车型和时段的页面输入契约。
3. 接入报价、结账和预约。用 PostgreSQL 验证时段冲突和事务一致性，再接真实支付。
4. 接入入场、出场、代客任务、时间线和车库核验。状态变化和事件记录使用同一事务。
5. 按模块增加 HTTP Adapter，并用真实后端重复 [浏览器验收](../../README.md#浏览器验收)。
