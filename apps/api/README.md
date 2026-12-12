# Autospace Lab API

第一课涵盖 NestJS 启动、Prisma 与 PostgreSQL 连接、GraphQL code-first 查询。REST 健康检查和 GraphQL Resolver 共用一个 `PrismaService`。初始迁移建好 `lab_info` 表并写入一条演示记录，`apiInfo` 会从数据库读取这条记录。

第二课增加注册、登录和角色授权。REST 与 GraphQL 共用一个 `AuthGuard`，每次验证 Bearer JWT 后从数据库读取账号当前角色。

第三课增加公司和成员关系。经理创建公司时自动绑定自己的账号，查询公司与成员时按当前账号的归属过滤。

第四课增加车库和车位库存。经理可以为所属公司创建车库、地址和首批车位，再给已有车库追加库存。

第五课增加公开车库搜索。按区域、地图范围、车型、价格和时段筛选车库，再按车型返回可用车位数和最低时价。

第六课增加顾客预约。API 选位并计算价格，PostgreSQL 阻止同一车位的预约时段重叠。

第七课增加 Stripe Checkout。先为顾客保留车位，收到已验签的支付成功事件后确认原预约，收到未支付的过期事件后释放车位。

第八课增加车辆入场、出场和预约时间线。经理办理本公司车库的预约，顾客可以查看自己的预约进度。

第九课增加代客泊车。顾客预约时可以选取车、还车或双程服务。同公司的代泊员按程领单，领取人用顾客提供的交接码完成该程。

第十课增加平台管理员审核。新车库需经管理员上架才能公开搜索和接受新预约。下架后已有预约仍可继续支付和履约。

第十一课增加顾客预约和经理订单分页、公开车库详情、区域列表与预约报价。订单列表批量读取时间线和代泊信息，报价与下单共享选位和计价规则。

第十二、十三课为 API 增加工程配置和生产构建，接通 Next.js 四种角色，补充单笔收据和成交前价格校验。详见[学习指南](../../docs/learning-guide.md)和[接口契约与权限](../../docs/api-contract.md)。

## 本地启动

需要 Node.js 24、pnpm 12.3.4 和 Docker Compose。以下命令均在 monorepo 根目录执行。首次创建本地环境文件时使用模板，已有文件则按模板补齐缺少的配置。

```sh
test -e apps/api/.env || cp apps/api/.env.example apps/api/.env
```

在 `apps/api/.env` 设置 `AUTH_JWT_SECRET`、`VALET_CODE_SECRET` 和 `AUTH_SEED_PASSWORD`。JWT 签名密钥和交接码密钥必须不同，各至少 32 字节，可分别运行 `openssl rand -hex 32` 生成。种子账号共用本地演示密码，密码至少 12 个字符，最多 72 个 UTF-8 字节。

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
| Jamie Torres | `jamie@autospace.test` | `valet` | Harbor Parking Co. |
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
  "query":"mutation ($input: CreateGarageInput!) { createGarage(input: $input) { id companyId name address zone verified slots { id type hourlyRateCents } } }",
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

另开终端，在仓库根目录向本地 Compose 演示库导入固定 ID 的搜索数据。先按[本地启动](#本地启动)完成 `db:seed`。脚本使用 Mina 的身份上架演示车库，保留有空位的 `Lesson 5 Harbor Pending` 为未审核状态，验证公开搜索会过滤它。

```sh
docker compose -f apps/api/compose.yml exec -T db \
  psql -X -v ON_ERROR_STOP=1 -U autospace -d autospace \
  < apps/api/scripts/search-fixtures.sql
node --env-file=apps/api/.env apps/api/scripts/verify-search.mjs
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

使用默认的 `STRIPE_MODE=off` 复验本课。顾客登录后可带 Bearer Token 调用 `createBooking(input: CreateBookingInput!)`。输入包含 `garageId`、`type`、`startsAt`、`endsAt`、`vehiclePlate` 和 `phone`。时间必须在未来且带时区，结束必须晚于开始。后端从 JWT 读取顾客身份，选出符合条件的最低价车位，并用成交时价和停车时长计算总价，向上取整到美分。此模式直接保存预约和首条 `BOOKED` 时间线。 [预约 Resolver](src/bookings/bookings.resolver.ts) · [选位与计价](src/bookings/bookings.service.ts)

手动预约第四课的车库时，先按第十课的[管理员操作](#管理员操作)上架。第六至九课的验收脚本会自动用 Mina 上架新建的测试车库。保留 API 进程，另开终端运行脚本。脚本默认请求 `http://127.0.0.1:3118`，可设置 `LESSON_API_URL`。它会在演示库创建测试账号、车库、车位和预约。

```sh
node --env-file=apps/api/.env apps/api/scripts/verify-booking.mjs
```

只在可丢弃的 Compose 演示库中运行数据库级验收。该模式会临时添加并发测试触发器和时间线故障约束，验收后清理测试对象。

```sh
LESSON_DB_CONTAINER=$(docker compose -f apps/api/compose.yml ps -q db) \
  node --env-file=apps/api/.env apps/api/scripts/verify-booking.mjs
```

只有一个车位时，两个顾客争抢重叠时段只会成功一次，另一个请求返回 `CONFLICT`。有备用车位时，数据库级验收会让两个请求都尝试低价车位，再确认其中一个重选备用车位。首条时间线写入失败时，预约也会回滚。 [预约验收脚本](scripts/verify-booking.mjs)

## 第七课验收 · Stripe 支付与预约确认

从第六课升级时，先停止旧 API。在 `apps/api/.env` 中选择模式，再从仓库根目录执行「本地启动」中的安装、迁移、构建、种子和启动命令。已有环境文件可按 [配置模板](.env.example) 补充字段，保留原数据库地址、JWT 密钥和种子密码。

| `STRIPE_MODE` | 行为 | 配置 |
| --- | --- | --- |
| `off`（默认） | 保留第六课的直接预约，创建 Checkout 返回 `503` | 不需要支付密钥 |
| `mock` | 本地生成模拟 Session，用 Stripe SDK 验签，预约和事件写入 PostgreSQL | 自行生成本地 `STRIPE_WEBHOOK_SECRET` |
| `test` | 调用 Stripe 测试环境创建托管 Checkout，接收 Stripe CLI 转发的事件 | `STRIPE_SECRET_KEY=sk_test_…` 和 CLI 提供的 `STRIPE_WEBHOOK_SECRET=whsec_…` |

开启 `mock` 或 `test` 时，GraphQL `createBooking` 返回 `FORBIDDEN`，顾客必须经过 Checkout。建议两个模式使用独立的演示数据库，切换模式时更换签名密钥并重启 API。当前不支持生产密钥。

### 本地验收

将 `STRIPE_MODE` 设为 `mock`，运行 `printf 'whsec_%s\n' "$(openssl rand -hex 32)"`，把结果写入 `STRIPE_WEBHOOK_SECRET`。其余 Stripe 字段可留空。启动 API 后，另开终端运行以下命令。

```sh
node --env-file=apps/api/.env apps/api/scripts/verify-stripe.mjs
```

[验收脚本](scripts/verify-stripe.mjs) 要求脚本和 API 都使用 `STRIPE_MODE=mock`，只为 `cs_test_mock_` 开头的 Session 模拟事件。它向 `http://127.0.0.1:3118` 注册测试顾客，用 Aria 创建车库，并写入测试预约。脚本验证服务端计价、并发重复创建、顾客隔离、占位、无签名或签名失效、金额和币种不符、未支付、重复投递和过期释放。模拟 Session 的 URL 仅返回提示，支付和过期由脚本发送已签名的测试事件触发。

**仅在可丢弃的本地 Compose 演示库执行以下命令。** 确认 API 连接的正是该容器。脚本会临时给时间线表增加故障约束，测试后移除。

```sh
LESSON_DB_CONTAINER=$(docker compose -f apps/api/compose.yml ps -q db) \
  node --env-file=apps/api/.env apps/api/scripts/verify-stripe.mjs
```

数据库级验收会核对重复事件只保存一份收据，同一 Session 只确认一条预约和一条初始时间线。时间线写入失败时，Webhook 返回 `500`，预约仍为 `PENDING_PAYMENT`，事件收据也回滚。移除约束后，重放同一事件可以完成确认。

### 接口与事务

| REST 接口 | 凭据与行为 |
| --- | --- |
| `POST /stripe/checkouts` | 顾客 Bearer Token。第六课的预约输入加 UUID `requestId`。服务端返回 `id`、`bookingId`、`sessionId`、`url`、`status`、`totalCents` 和 `currency`。 |
| `GET /stripe/checkouts/:id` | 用原顾客的 Bearer Token 和本地 Checkout ID 查询状态。其他顾客查询得到 `404`。 |
| `GET /stripe/return` | 浏览器成功或取消后的默认返回地址，只显示查询提示。可用 `STRIPE_SUCCESS_URL` 和 `STRIPE_CANCEL_URL` 自定义跳转地址。 |
| `POST /stripe/webhook` | 使用原始请求体和 `Stripe-Signature` 验签。仅处理匹配本地 Checkout 的测试事件。 |

1. [StripeService](src/stripe/stripe.service.ts) 调用 [BookingsService](src/bookings/bookings.service.ts) 选位和计价，在一个事务中创建 `PENDING_PAYMENT` 预约与本地 Checkout。本课将[美元支付金额](https://docs.stripe.com/api/payment_intents/create)限制在 50 至 99,999,999 美分，预约开始时间须晚于 45 分钟的支付窗口。重复提交沿用同一顾客、同一 `requestId` 和原请求内容，改动内容会返回 `409`。
2. 事务提交后，[StripeGateway](src/stripe/stripe.gateway.ts) 用本地 Checkout ID 构造 [Stripe 幂等键](https://docs.stripe.com/api/idempotent_requests)，金额来自预约快照。遇到网络错误时用同一个 `requestId` 重试。
3. [StripeController](src/stripe/stripe.controller.ts) 接收回调并交给 Gateway [使用原始请求体验签](https://docs.stripe.com/webhooks)。对已支付的 `checkout.session.completed`，服务用 `FOR UPDATE` 锁住 Checkout，校验 Session、美元币种和金额，按事件 ID 去重。只有待支付的预约能转为 `BOOKED`，初始时间线与事件收据在同一事务中落库。即使[同一 Session 的回调并发到达](https://docs.stripe.com/checkout/fulfillment.md?ui=full-page)，也只确认一次。
4. 收到未支付的 `checkout.session.expired` 时，待支付预约转为 `EXPIRED`。此时[公开搜索](src/parking/availability.ts)与[数据库排斥约束](prisma/migrations/20261212030100_stripe_checkout/migration.sql)同时释放车位。

**关闭浏览器或到达本地截止时间不会释放库存。** 若因配置无效等原因导致远端 Session 创建失败、创建结果不确定，或未收到过期事件，车位可能持续占用，需要人工对账。本课未实现自动对账和退款。

### 可选的 Stripe 测试环境联调

使用单独的演示库。安装 Stripe CLI 后，保持以下转发进程运行。

```sh
stripe login
stripe listen --events checkout.session.completed,checkout.session.expired \
  --forward-to http://127.0.0.1:3118/stripe/webhook
```

在 `apps/api/.env` 中选择 `test`，填写同一测试环境的 API 密钥与本次 CLI 输出的签名密钥，重启 API。准备第二课的有效顾客令牌 `customer_token` 和已[上架](#管理员操作)且有空闲轿车位的 `garage_id`。以下示例预约两小时后的一小时车位。需要重试时沿用已有的 `checkout_body`，只重跑请求。

```sh
api=http://127.0.0.1:3118
checkout_body=$(node -p 'const start = Date.now() + 7200000; JSON.stringify({
  requestId: require("node:crypto").randomUUID(),
  garageId: process.argv[1],
  type: "CAR",
  startsAt: new Date(start).toISOString(),
  endsAt: new Date(start + 3600000).toISOString(),
  vehiclePlate: "STRIPE-DEMO",
  phone: "+14155550100"
})' "$garage_id")

curl -fsS "$api/stripe/checkouts" -H "Authorization: Bearer $customer_token" \
  -H 'Content-Type: application/json' --data "$checkout_body"
```

打开响应中的 `url`，用 [Stripe 测试卡](https://docs.stripe.com/testing#cards) 完成付款。将响应的 `id` 填入 `checkout_id`，等 CLI 显示成功回调后查询，预期原 `bookingId` 的状态为 `BOOKED`。

```sh
curl -fsS "$api/stripe/checkouts/$checkout_id" -H "Authorization: Bearer $customer_token"
```

## 第八课验收 · 预约状态流转与时间线

### 一次性验收

启动 Docker 后，从仓库根目录执行。需要 Bash 和 curl，无需配置 `.env` 或 Stripe 账号。

```sh
pnpm install --frozen-lockfile
bash apps/api/scripts/verify-isolated.sh
```

[隔离脚本](scripts/verify-isolated.sh) 使用独立的 PostgreSQL 17 容器、随机本机端口和临时凭据。完成迁移、编译和种子初始化后，脚本分两轮启动 API，默认验证第八课的自驾、第九课的代泊和第十课的审核，结束后停止测试 API 并移除容器。

1. [支付与入出场](scripts/verify-visit.mjs) 使用 `mock`。脚本注册顾客、登录 Aria、创建车库并发送本地签名的模拟 Stripe 事件。顾客最终应读到三条有序记录，出场后再收到同一 Session 的成功通知也不会退回 `BOOKED`。
2. [数据库验收](scripts/verify-visit-db.mjs) 使用 `off` 直接预约。脚本检查跨公司隔离和角色权限，再让两个请求同时等待同一笔预约的行锁。入场、出场各应成功一次，另一次返回 `CONFLICT`，每步只多一条记录。脚本还会分别强制入场、出场事件插入失败，确认状态和历史一起回滚，解除故障后可重试。两次故障注入可能产生预期的数据库错误日志，请以各项 `PASS` 和脚本退出码 0 为准。

### 在本地演示库查看时间线

从第七课升级时，先停止旧 API。默认 `off` 沿用第六课直接预约。若要复跑支付流程，先按第七课设置 `mock` 和独立的本地签名密钥。按照[本地启动](#本地启动)重新生成 Prisma Client、迁移、构建并启动 API。仅在 `mock` 模式下另开终端执行以下命令，脚本会在演示库保留测试数据。

```sh
node --env-file=apps/api/.env apps/api/scripts/verify-visit.mjs
```

手动操作使用 `POST http://127.0.0.1:3118/graphql` 和第二课的 Bearer Token。准备一笔 Aria 所属车库的 `BOOKED` 自驾预约，取第六课 `createBooking.id` 或第七课 Checkout 响应中的 `bookingId`。复用第三课的 `api`、`login_demo` 和 `gql`，用原顾客的 `customer_token` 查看结果。

```sh
aria_token=$(login_demo aria@autospace.test)
booking_id='替换为已确认的预约 UUID'

for action in CHECK_IN CHECK_OUT; do
  gql "$aria_token" "$(node -p 'JSON.stringify({
    query:"mutation ($id: ID!, $action: VisitAction!) { recordVisit(bookingId: $id, action: $action) { id status } }",
    variables:{id:process.argv[1],action:process.argv[2]}
  })' "$booking_id" "$action")"
done

gql "$customer_token" "$(node -p 'JSON.stringify({
  query:"query ($id: ID!) { bookingProgress(bookingId: $id) { id status timeline { id step status occurredAt actorName } } }",
  variables:{id:process.argv[1]}
})' "$booking_id")"
```

| step | 状态 | 触发条件 | actorName |
| --- | --- | --- | --- |
| 1 | `BOOKED` | 直接预约或支付确认 | `null` |
| 2 | `CHECKED_IN` | 经理执行 `CHECK_IN` | Aria Patel |
| 3 | `CHECKED_OUT` | 经理执行 `CHECK_OUT` | Aria Patel |

只有车库所属公司的经理可以调用 `recordVisit`。该公司经理和预约顾客本人可读时间线。GraphQL 通过 `errors[].extensions.code` 返回错误码。未登录为 `UNAUTHENTICATED`，角色不符为 `FORBIDDEN`，经理跨公司操作、顾客读取他人预约或预约不存在为 `NOT_FOUND`。待支付、已过期、跳步、重复或逆向操作均为 `CONFLICT`。

[访问入口](src/bookings/visits.resolver.ts) 从登录身份取得操作者。[业务服务](src/bookings/visits.service.ts) 通过[共享流转规则](src/bookings/booking-flow.ts) 核对历史步骤，按公司归属和旧状态执行条件更新，在同一事务内追加事件，查询时用同一快照读取状态和时间线。[迁移](prisma/migrations/20261212040000_booking_visits/migration.sql) 将已有确认记录设为第 1 步，限制每笔预约每步唯一，并校验步骤、状态与操作者的组合。

本课仅覆盖自驾三步流程。待支付或已过期的预约可以没有时间线。经理办理入场、出场时不校验当前时间。提前出场仍保留原预约区间，搜索和分配都继续按原时段计算占用。

## 第九课验收 · 代客泊车与任务分配

### 一次性验收

启动 Docker 后在仓库根目录执行。脚本自动生成临时密钥，无需修改开发库或配置 Stripe 账号。

```sh
pnpm install --frozen-lockfile
bash apps/api/scripts/verify-isolated.sh
```

- [业务验收](scripts/verify-valet.mjs) 在 `mock` 模式验证计价、Checkout 重试、签名回调和单程、双程交接。待支付或已过期的任务不可领取。双程用例在预留后、付款前下架车库，验证已有订单仍可支付、取车和还车。复用同一 `requestId` 改动取车或还车地点会得到 HTTP `409`。
- [并发与回滚验收](scripts/verify-valet-db.mjs) 在 `off` 模式用 PostgreSQL 行锁让两个请求同时等待。Jules 和 Jamie 抢同一程时仅一人成功，领取人重复确认也仅成功一次。每轮另一请求得到 `CONFLICT`，数据库只多一条事件。
- 脚本会故意触发 `23514` 约束错误，验证还车任务和代泊时间线写入失败后的回滚。脚本会核对失败前后的数据并重试，以各项 `PASS` 和退出码 0 为准。

### 在本地演示库走完双程代泊

从第八课升级时先停止旧 API，保留原有数据库地址和密码，新增独立的 `VALET_CODE_SECRET`。按[本地启动](#本地启动)重新生成 Prisma Client、应用[代泊迁移](prisma/migrations/20261212050000_valet_tasks/migration.sql)、构建并运行 `db:seed` 补齐 Jamie，再启动服务。已有自驾预约继续走三步流程。

在默认的 `STRIPE_MODE=off` 下，顾客用 `createBooking` 直接预约。若要验证支付，在第七课 `mock` 模式启动 API 后另开终端，运行以下命令，测试数据会保留在演示库中。

```sh
node --env-file=apps/api/.env apps/api/scripts/verify-valet.mjs
```

手动实验可选用第四课 Aria 创建、已[上架](#管理员操作)且有空位的车库。给第六课的预约输入或第七课的 Checkout 请求增加 `pickupLocation: "Ferry Building"` 和 `dropoffLocation: "Union Square"`，记下预约 UUID。两个地点都可省略，去掉首尾空白后最多 160 个字符，空白视为未选。[预约服务](src/bookings/bookings.service.ts) 按非空地点各收 700 美分，与预约同一事务创建对应的 `ValetTask`。自驾、单程、双程分别产生 3、5、7 条完整时间线记录。

等状态到达 `BOOKED`，使用对应账号的 Bearer Token 向 `POST http://127.0.0.1:3118/graphql` 发送下列操作。所有写入用同一个 `bookingId`，领取人取自登录身份。代泊员可以先查 `{ valetTasks { bookingId leg location status bookingStatus assignedToMe } }`，只会看到同公司可领取的任务和本人已领、已完成的任务。

| 步骤 | 账号与操作 | 预约状态 |
| --- | --- | --- |
| 1 | 顾客直接预约或支付确认 | `BOOKED` |
| 2 | Jules 调用 `claimValetTask`，传 `leg: PICKUP` | `VALET_ASSIGNED_FOR_CHECK_IN` |
| 3 | 顾客查询取车码，Jules 调用 `completeValetTask` 确认取车 | `VALET_PICKED_UP` |
| 4 | Aria 调用 `recordVisit`，传 `action: CHECK_IN` | `CHECKED_IN` |
| 5 | Jamie 调用 `claimValetTask`，传 `leg: RETURN` | `VALET_ASSIGNED_FOR_CHECK_OUT` |
| 6 | Aria 调用 `recordVisit`，传 `action: CHECK_OUT` | `CHECKED_OUT` |
| 7 | 顾客查询还车码，Jamie 调用 `completeValetTask` 确认还车 | `VALET_RETURNED` |

下列操作每次选一个发送。`id` 为预约 UUID，`leg` 依次取 `PICKUP` 和 `RETURN`。只有顾客本人可在交接阶段取得该程六位码，领取者将其作为字符串传入 `code`。最后用第八课的 `bookingProgress` 核对顺序和操作者。

```graphql
mutation Claim($id: ID!, $leg: ValetLeg!) {
  claimValetTask(bookingId: $id, leg: $leg) { status bookingStatus assignedToMe }
}

query Code($id: ID!, $leg: ValetLeg!) {
  handoffCode(bookingId: $id, leg: $leg)
}

mutation Complete($id: ID!, $leg: ValetLeg!, $code: String!) {
  completeValetTask(bookingId: $id, leg: $leg, code: $code) { status bookingStatus }
}
```

Sam 跨公司抢单或代泊员领取不存在的任务得到 `NOT_FOUND`，非领取者确认或交接码错误得到 `FORBIDDEN`，提前还车、重复领取和重复完成得到 `CONFLICT`。[代泊服务](src/bookings/valet.service.ts) 在领取时要求 `valetId` 为空，完成时要求领取人匹配且 `completedAt` 为空。仅更新一行才推进预约并写入时间线，任一步失败整笔事务回滚。

交接码按预约、行程和领取人派生，随业务阶段失效。上线前还需考虑独立过期时间、错误尝试限流、未领任务的位置脱敏、人员排班和改派。当前每种状态只能记录一次，支持改派前需调整事件唯一性。

## 第十课验收 · 平台管理员与车库审核

### 一次性验收

启动 Docker，在仓库根目录执行。需要 Node.js 24、pnpm、Bash 和 curl，无需配置开发库或 Stripe 账号。

```sh
pnpm install --frozen-lockfile
bash apps/api/scripts/verify-isolated.sh --admin
```

去掉 `--admin` 一起验证第八、九课。改为 `--all` 回归第五至十一课。脚本使用临时 PostgreSQL 17，比较迁移结果与 Prisma Schema，分别以 `mock` 和 `off` 启动 API。

- [接口验收](scripts/verify-admin.mjs) 用 Aria 和 Drew 创建两家公司的车库。Mina 可跨公司查询和审批。经理、代泊员和顾客访问审核接口得到 `FORBIDDEN`，未登录得到 `UNAUTHENTICATED`。脚本还验证伪造字段、上下架、直接预约、模拟支付与已有订单履约。并发下单时，若车库在同一笔 Checkout 的两次请求之间下架，同一顾客用原请求内容和请求 ID 仍能拿到原订单。换请求 ID 新订得到 `404`，沿用原 ID 修改内容得到 `409`。
- [数据库验收](scripts/verify-admin-db.mjs) 让两次审核同时等待车库行锁，确认只新增一条审核记录。随后分别验证先下架和先预约两种顺序。故意让审核历史写入失败会触发 `23514`，脚本核对车库状态和历史一起回滚。以最后的 `PASS lesson 10 — all checks completed` 和退出码 0 为准。

### 管理员操作

从第九课升级时先停止旧 API，按[本地启动](#本地启动)重新生成 Prisma Client、应用[审核迁移](prisma/migrations/20261212060000_garage_reviews/migration.sql)、构建、运行种子并启动 API。迁移保留车库原有的 `verified`，历史从首次状态变更开始记录。另开终端复用第三课的 `api`、`login_demo`、`gql` 和第四课的 `garage_id`，在本地演示库中执行。

```sh
admin_token=$(login_demo mina@autospace.test)
gql "$admin_token" '{"query":"{ adminGarages(verified:false, skip:0, take:20) { total items { id name companyName verified slotCount } } }"}'

inspect_garage=$(node -p 'JSON.stringify({
  query:"query ($id: ID!) { adminGarage(id: $id) { name zone address verified slots { type hourlyRateCents } reviews { verified adminName reviewedAt } } }",
  variables:{id:process.argv[1]}
})' "$garage_id")

review_garage() {
  gql "$admin_token" "$(node -p 'JSON.stringify({
    query:"mutation ($id: ID!, $verified: Boolean!) { setGarageVerified(garageId: $id, verified: $verified) { id name verified } }",
    variables:{id:process.argv[1], verified:JSON.parse(process.argv[2])}
  })' "$garage_id" "$1")"
}

gql "$admin_token" "$inspect_garage"
review_garage true
gql "$admin_token" "$inspect_garage"
```

- [管理接口](src/garages/admin-garages.resolver.ts) 中 `adminGarages` 省略 `verified` 返回全部，`false` 同时包括未审核和已下架。默认 `skip=0`、`take=20`，每页 1–50 条。`slotCount` 是总库存。详情按变更顺序倒序返回最近 20 条审核记录，数据库保留完整历史。
- 运行 `review_garage false` 下架，`review_garage true` 重新上架。[审核服务](src/garages/admin-garages.service.ts) 从当前身份取得审核人，使用 `FOR UPDATE` 锁住车库。同一状态重复提交不追加历史。再次执行 `gql "$admin_token" "$inspect_garage"` 核对。
- 未上架的车库仍可由本公司经理管理。[公开搜索](src/garage-search/garage-search.service.ts) 会隐藏它。直接预约返回 GraphQL `NOT_FOUND`，新建 Checkout 在支付模式开启时返回 HTTP `404`。[预约分配](src/bookings/bookings.service.ts) 在事务中用 `FOR SHARE` 验证上架状态。先下架则拒绝新预约，先预留成功则原订单可继续支付和履约。

## 第十一课验收 · GraphQL 查询体系与接口补全

### 一次性验收

在仓库根目录执行。需要 Node.js 24、pnpm、Docker、Bash 和 curl。脚本在独立 PostgreSQL 17 上建库并编译、启动本地 NestJS，结束后自动移除测试容器。无需配置开发库或 Stripe 账号。

```sh
pnpm install --frozen-lockfile
bash apps/api/scripts/verify-isolated.sh --queries
# 可选，回归第五至十一课，包含故障注入和并发测试
bash apps/api/scripts/verify-isolated.sh --all
```

- [Schema 校验](scripts/check-operations.mjs) 通过本机 API 的 introspection 检查 [operations.graphql](scripts/operations.graphql) 中的五个具名操作和共享 Fragment。
- [业务验收](scripts/verify-queries.mjs) 用 Alice 与 Bob 验证顾客隔离，用 Aria 与 Drew 验证公司隔离。覆盖分页边界、相同开始时间的排序、满位详情、下架后历史订单和区域去重。每小时 1001 美分的车位停车半小时收 501 美分，双程代泊共 1901 美分。重复报价前后核对预约、Checkout、代泊任务和时间线的记录数。
- `mock` 模式通过本地签名回调验证待支付占位、过期释放、支付确认后两种列表显示同一笔订单。`off` 模式直接预约并验证入场后的时间线。没有向 Stripe 云端发送请求。
- [SQL 次数检查](scripts/query-count.mjs) 在一次性数据库中使用 `pg_stat_statements`，分别对比顾客列表和指定车库经理列表读取 1 笔与 10 笔订单的 SELECT 次数。统计包含认证查询，排除统计本身。脚本要求每组两次请求的 SELECT 次数相同。以最后的 `PASS lesson 11 — all checks completed` 和退出码 0 为准。

### 调用查询

从第十课升级无需新依赖或迁移。按[本地启动](#本地启动)重新构建并重启 API。使用 `POST /graphql`，受保护操作带 `Authorization: Bearer <accessToken>`。整份文档作为 `query` 发送时，用 `operationName` 指定表中的操作名。

| 操作名 | Query | 身份 | 参数与返回 |
| --- | --- | --- | --- |
| `Mine` | `myBookings` | customer | 当前顾客的 `{ total, items }`，支持 `skip`、`take` |
| `Orders` | `companyBookings` | manager | 默认本公司全部车库，可传 `garageId` 筛选。跨公司和不存在的车库均返回 `NOT_FOUND` |
| `Areas` | `garageAreas` | 公开 | 已上架车库所在区域，去重并排序 |
| `Detail` | `publicGarage` | 公开 | 文档变量 `id`、`start`、`end` 对应车库 UUID 和带时区的起止时间。满位时保留 `supportedTypes`，`availability` 为空。未上架返回 `NOT_FOUND` |
| `Quote` | `quoteBooking` | customer | `input` 包含 `garageId`、`type`、`startsAt`、`endsAt`，可选 `pickupLocation`、`dropoffLocation`。返回停车费、两程代泊费和总价，满位返回 `CONFLICT` |

复用第三课的 `api`、`login_demo` 和 `gql`，以 Aria 身份查看前五笔订单。也可从仓库根目录单独运行第一条命令校验本地开发 Schema。

```sh
node --env-file=apps/api/.env apps/api/scripts/check-operations.mjs
orders=$(node -p 'JSON.stringify({
  query: require("node:fs").readFileSync("apps/api/scripts/operations.graphql", "utf8"),
  operationName: "Orders",
  variables: {skip: 0, take: 5}
})')
gql "$(login_demo aria@autospace.test)" "$orders"
```

[订单查询](src/bookings/booking-queries.service.ts) 在同一个 `RepeatableRead` 事务中使用相同的权限条件读取总数和列表。按 `startsAt`、`id` 倒序，默认跳过 0 条、读取 20 条，每页 1–50 条。只展示已确认和后续履约订单，金额取下单快照。经理筛选车库时仍保留公司范围。每页批量预取代泊任务与时间线，[字段解析器](src/bookings/booking-queries.resolver.ts) 从父对象读取车库名与事件。即使省略时间线字段，当前实现仍会预取时间线。

[车库详情](src/garage-search/garage-search.service.ts) 按 ID 读取，不受搜索列表上限影响。[报价](src/bookings/bookings.service.ts) 只读取当前可用的最低价车位，不预留库存。正式下单会重新选位并执行相同的[计价规则](src/bookings/booking-pricing.ts)。支付模式开启时还要满足 45 分钟支付窗口和 50–99,999,999 美分的金额限制。

## 第十二课验收 · 运行环境与 HTTP

默认以开发模式监听回环地址。启动时验证数据库 URL、监听参数、JWT 和交接码密钥、CORS 与支付配置。配置示例见 [.env.example](.env.example)。浏览器由 Next.js 服务端转发业务请求，无需设置跨域白名单。开发环境可打开 [Swagger](http://127.0.0.1:3118/docs)。生产配置、迁移账号、备份与恢复见[部署手册](../../docs/deployment.md)。

```sh
# 以下 curl 命令要求本地 API 在运行
curl -i http://127.0.0.1:3118/auth/me
curl -fsS http://127.0.0.1:3118/docs-json | node -pe 'Object.keys(JSON.parse(require("node:fs").readFileSync(0,"utf8")).paths)'

# 以下命令使用独立容器，不需要开发库
bash apps/api/scripts/verify-isolated.sh --platform
```

无凭据的请求应得到 401。将响应头 `X-Request-Id` 与响应体、JSON 日志中的 `requestId` 对照。隔离测试还检查超大请求体、GraphQL 错误、日志脱敏、生产内省开关和 CORS 预检。

## 第十三课验收 · Next.js 与业务回归

在仓库根目录启动 `pnpm dev:nest`，浏览器进入 [登录页](http://127.0.0.1:3208/login)。页面通过 [HTTP 客户端](../web/src/lib/parking/http.ts) 调用 REST 和 GraphQL。[顾客适配器](../web/src/lib/parking/nest-customer.ts) 读取 `myBooking(id)` 以恢复本人收据，提交前将 `expectedTotalCents` 与事务内重算的总额比对。[运营适配器](../web/src/lib/parking/nest-operations.ts) 处理经理、代泊和审核请求。

```sh
pnpm verify:api
pnpm verify:web
```

依次运行。API 套件包含故意违反约束的回滚实验，预期日志可能出现 `INTERNAL_SERVER_ERROR`。以脚本断言和退出码判断结果。Web 套件需要 Chrome，覆盖签名模拟支付与直接预约两条路径。两者都不调用真实 Stripe。完整验收范围、账号和局限见[学习指南](../../docs/learning-guide.md)。
