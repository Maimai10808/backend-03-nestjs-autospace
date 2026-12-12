# Autospace Lab 学习笔记 · 第 12–13 课

**先跟踪一笔 30 美元的订单。** 顾客订两小时车位，另选代取和代还。经理看得到车牌，代泊员能领任务，只有顾客能看到当前交接码。如果管理员在这时下架车库，谁还能继续操作？沿着这笔订单，从页面读到数据库，就能把前十一课和最后两课串起来。

[启动项目](../README.md) · [API 实验](../apps/api/README.md) · [全部接口和权限矩阵](api-contract.md) · [部署与数据库恢复](deployment.md)

## 一、先动手，记录一笔真实预约

按 [API 本地启动](../apps/api/README.md#本地启动) 完成安装、迁移、种子和启动。另开终端在仓库根目录执行 `pnpm dev:nest`，打开 [工作台](http://127.0.0.1:3208/login)。首次练习两端都选 `off`，先观察没有收款的履约流程。不同账号用独立浏览器配置文件，或登出后换账号。普通标签页共享 Cookie。

| 顺序 | 谁在操作               | 动作与观察                                                                                                                                                                                          |
| ---- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Aria，经理             | 用 `aria@autospace.test` 和本机种子密码登录。在 Manager 新建车库，选择 CAR，每小时 8 美元，建两个车位，再 Add slots。记住管理页 URL 和区域名。                                                      |
| 2    | Drew，另一家公司的经理 | 用 `drew@autospace.test` 打开同一个管理 URL，应显示 Not found。此时顾客也搜不到待审核车库。两个结果相似，前者受公司归属限制，后者受上架状态限制。                                                   |
| 3    | Mina，平台管理员       | 用 `mina@autospace.test` 打开 Admin，进入 Review details，执行 Verify garage。核对审核人和时间。                                                                                                    |
| 4    | 新顾客                 | 从登录页注册，选刚才的区域和明天 10:00–12:00 PT，填车牌、电话、取车与还车地址。Review quote 应显示停车 16 美元、两程各 7 美元，共 30 美元。更改表单需重新报价。确认后复制 `/bookings/<bookingId>`。 |
| 5    | Jules，代泊员          | 用 `jules@autospace.test` 领取 pickup。顾客刷新预约详情，把六位码交给取车人。Jules 确认取车后，Aria 才能办理 Check in。                                                                             |
| 6    | Jules 和 Aria          | 入场后 Jules 领取 return。此时必须等经理 Check out。出场后顾客刷新并提供还车码，Jules 完成还车。                                                                                                    |
| 7    | 顾客和 Mina            | 顾客刷新，核对七条时间线及交接码消失。Mina 下架后，公开搜索不再显示该车库，旧收据仍可读。顾客退出后打开收据地址，再登录可回到原单。                                                                 |

其他种子身份见 [seed.ts](../apps/api/src/seed.ts)。Nina 适合测试首次创建公司，Jamie 适合与 Jules 抢同一个任务，Sam 属于 Drew 所在公司。种子不含顾客、车库或预约。已有账号再次执行 seed 不会重置密码。

### 把界面状态和数据库对上

双程预约的标准路线由 [booking-flow.ts](../apps/api/src/bookings/booking-flow.ts) 生成。只选一程会少两个事件，自驾只有三条。付款中的占位尚未进入履约时间线。

```text
BOOKED
  → VALET_ASSIGNED_FOR_CHECK_IN → VALET_PICKED_UP
  → CHECKED_IN
  → VALET_ASSIGNED_FOR_CHECK_OUT → CHECKED_OUT → VALET_RETURNED
```

在开发库执行下列只读查询。将示例 UUID 换成收据里的预约 ID。观察每个 step、当前状态及最后事件是否一致。使用部署环境时按[部署手册](deployment.md)中的数据库入口切换，不要把真实用户信息粘到日志里。

```sh
docker compose -f apps/api/compose.yml exec -T db psql -U autospace -d autospace <<'SQL'
SELECT b.id, b.status AS current_status, b.total_cents,
       e.step, e.status AS event_status, e.occurred_at
FROM bookings b
LEFT JOIN booking_timeline_events e ON e.booking_id = b.id
WHERE b.id = '00000000-0000-0000-0000-000000000000'
ORDER BY e.step;
SQL
```

## 二、先沿调用链读代码

```text
浏览器
  ├─ GET 预约详情 → Next Server Component → requireActor → GET /auth/me
  │                                      → parking.getBooking
  └─ 提交预约 → Server Action → 校验表单 → parking.quote / startCheckout
                             ↓
           server-only HTTP → REST Controller 或 GraphQL Resolver
                             ↓
            AuthGuard → 当前用户与角色 → Service 的资源范围、事务
                             ↓
             Prisma → PostgreSQL 的约束、锁、订单与时间线
```

### 1. 身份是怎样传到 GraphQL 的

打开 [session-actions.ts](../apps/web/src/lib/parking/session-actions.ts)。注册先创建顾客，再用邮箱和密码换取 JWT。Next 用同一个 JWT 读取 `/auth/me` 确认身份，再写 `autospace-access`。这个 Cookie 是 HttpOnly、SameSite=Lax、路径 `/`，有效期 15 分钟。生产默认启用 Secure。浏览器不会把 JWT 当作页面属性传给 React 组件。

接着看 [session.ts](../apps/web/src/lib/parking/session.ts) 和 [http.ts](../apps/web/src/lib/parking/http.ts)。`getActor` 在同一次 React 服务端渲染中复用结果。受保护请求仅向配置好的 API 发送 Bearer，公开搜索不附带令牌。请求不走共享缓存，禁止跟随重定向，设置 15 秒超时。直达页面时 [安全返回路径](../apps/web/src/lib/parking/session-path.ts) 会过滤站外路径和不属于该角色的目标。

最后看 [AuthGuard](../apps/api/src/auth/auth.guard.ts)。它从 REST 或 GraphQL context 取 request，验证签名和有效期，再从库中读用户当前角色。给顾客隐藏管理员按钮只负责界面体验。真正的权限判断发生在 Guard 和带资源范围的数据库查询中。退出只清浏览器 Cookie，已有令牌在到期前依然有效。

### 2. Resolver 和 Service 到底怎样分工

以 [顾客详情页](../apps/web/src/app/bookings/[bookingId]/page.tsx) 为例，按下面四个断点读一次请求。

1. [顾客适配器](../apps/web/src/lib/parking/nest-customer.ts) 的 `detail` 发送 `myBooking(id)`，选择页面要用的字段。列表省略地址和交接码，单笔详情才读取地址。
2. [BookingQueriesResolver](../apps/api/src/bookings/booking-queries.resolver.ts) 接受 GraphQL 的 `ID`，用 Pipe 验证 UUID，再把 `@GetUser()` 取得的身份和预约 ID 交给 `receipt(user.id, id)`。这里负责协议、角色声明和参数转换。
3. [BookingQueriesService](../apps/api/src/bookings/booking-queries.service.ts) 通过 `where: { id, customerId }` 查本人订单，在同一份数据库快照读取车位、费用、任务和有序事件。另一位顾客即使知道 UUID 也得不到详情。付款中和过期状态供结账页恢复使用，普通收据页只展示已确认订单。
4. 只有到了交接节点，Web 才额外请求 `handoffCode`。代泊员拿到任务后仍需顾客提供码。确认操作由 [ValetService](../apps/api/src/bookings/valet.service.ts) 校验领取人、公司、阶段和交接码。

**复习题** 如果增加一个 REST 收据接口，哪些代码能复用？可以直接复用 `receipt` 里的归属查询与金额还原。新 Controller 负责路由、用户提取、参数验证和 HTTP 返回。把所有权检查留在 Service，可以让两种入口遵守同一条规则。

### 3. 报价、占位和付款是三个时间点

- [表单](../apps/web/src/features/customer/booking-form.tsx) 与 [Server Action](../apps/web/src/features/customer/actions.ts) 先按太平洋时间解析输入，再把带时区的时间送给 Nest。报价阶段用 `quoteBooking`，不提交手机号、车牌和定价。修改表单会取消当前确认状态。输入指纹用于识别同一次确认，服务端仍需重新校验所有输入。
- [BookingsService](../apps/api/src/bookings/bookings.service.ts) 按车型、时间、费率和 ID 选位。库存判断是半开区间，10:00–12:00 与 12:00–13:00 可以连续安排。正式写入时共享锁重新检查上架状态，排斥约束防止同车位时间重叠，竞争失败最多尝试三次。若备用车位更贵，`expectedTotalCents` 与重算金额不同，返回冲突并要求重报。旧 API 调用者可以不传期望价，服务端始终独立计价。
- [计价](../apps/api/src/bookings/booking-pricing.ts) 用整数美分和毫秒算停车费，向上取整到分。收据取成交时价和成交总额，按当前两程等价规则还原服务费。如果未来去程、返程费率不同或有折扣，应新增分项金额快照与规则版本，再发布新计价逻辑。
- 开启支付后，[StripeService](../apps/api/src/stripe/stripe.service.ts) 事务内先创建待支付预约和 Checkout，提交后才请求 Stripe。相同顾客与 `requestId` 加相同输入复用 Checkout。变更输入复用旧 ID 会冲突。网络结果不明时保留当次确认状态，重试同一意图。刷新或离开页面后，表单的临时状态不会持久化。
- [Webhook](../apps/api/src/stripe/stripe.controller.ts) 读取原始字节验签，再校验 Session、金额、币种与状态。成功事件推进原预约，过期事件释放库存。浏览器返回地址只负责读取结果。直接预约没有 Checkout 幂等键，网络中断后先查 My bookings，避免在还有其他空位时重复下单。

### 4. 订单为什么不会和时间线分离

经理和代泊员最终都调用 [advance](../apps/api/src/bookings/booking-flow.ts)。它按订单包含的代泊程数生成合法路线，核对历史前缀和当前状态，然后带旧状态做条件更新。只有影响一行时才插入下一条事件。两个请求同时办理入场，后提交的请求不能再次推进。订单、任务和事件共用事务客户端，事件落库失败时前两项也回滚。

读订单列表时看 [查询服务](../apps/api/src/bookings/booking-queries.service.ts) 的分页和 [ResolveField](../apps/api/src/bookings/booking-queries.resolver.ts) 的父对象取值。列表与总数共用过滤条件，批量预取关联数据。用 `bash apps/api/scripts/verify-isolated.sh --queries` 看实际 SQL 数。这里比较的是一页 1 行和 10 行时查询次数是否增长，无法据此推导出大数据量下的响应时间。

## 三、第十二课 · 服务怎样具备部署条件

| 要解决的问题                   | 读哪段代码                                                                                              | 怎么做实验                                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 启动参数有误时在哪里停         | [环境校验](../apps/api/src/platform/environment.ts) 与 [AppModule](../apps/api/src/app.module.ts)       | 对照 `.env.example`，观察无效地址、相同密钥、生产开启 mock 被拒绝。                                                 |
| 哪些文档可以公开               | [main.ts](../apps/api/src/main.ts) 和 [Swagger](../apps/api/src/platform/swagger.ts)                    | 对比开发与生产的 `/docs-json`，以及 GraphQL 内省开关。业务操作从 [契约](api-contract.md) 查。                       |
| 如何定位一次失败               | [请求日志](../apps/api/src/platform/request-log.ts) 和 [异常过滤器](../apps/api/src/platform/errors.ts) | 不带令牌请求 `GET /auth/me`，拿响应头 ID 查同一次 401。再看 GraphQL 返回 HTTP 200 时的 `errors[].extensions.code`。 |
| 浏览器为何不需要直连 API       | [Web HTTP](../apps/web/src/lib/parking/http.ts) 和 [CORS 配置](../apps/api/src/main.ts)                 | Next 服务端调用 Nest，默认 CORS 留空。对确有浏览器直连需要的来源，按协议、主机、端口逐个配置。                      |
| 数据库迁移失败时能否启动新版本 | [Compose](../compose.deploy.yaml)、[初始化](../deploy/init-db.sql) 和 [授权](../deploy/grants.sql)      | 在独立卷上看 migrate 退出码，再看 API ready 和 Web healthy。核对运行账号不能写迁移历史。                            |

部署按 [单机部署与恢复手册](deployment.md) 进行。先用运行时账号执行一笔真实写操作，再验证备份恢复。只看 `/health/ready` 能确认数据库连接，不能证明表权限、迁移或支付回调正确。数据库变更优先采用向后兼容迁移，旧镜像回退前检查它是否仍能读取新表结构。

## 四、第十三课 · Mock 与真实 API 的边界

| 事项     | 独立 Mock                    | Nest 模式                                                                  |
| -------- | ---------------------------- | -------------------------------------------------------------------------- |
| 启动     | 默认 `pnpm dev`，无 API 依赖 | `pnpm dev:nest`，API 地址仅服务端可读                                      |
| 数据     | 进程内共享，重启 Web 重置    | PostgreSQL 持久化，切换角色按本人或公司过滤                                |
| 身份     | 选择演示账号，独立 Cookie    | 邮箱密码，客户自行注册，运营账号由种子预置                                 |
| 上架     | 核验是标记，未核验车库仍可搜 | 未上架不可公开搜索、报价或新订。下架后已有单继续履约                       |
| 库存     | 内存过滤与演示支付           | 事务、约束和状态共同控制库存，待支付也占位                                 |
| 操作失败 | 可以用演示按钮体验重试       | 权限不足、资源不可见、冲突、连接中断分别处理。Nest 不可用时不会回退到 Mock |

### 选择支付实验

1. **直接预约**。Web 的 `AUTOSPACE_CHECKOUT_MODE` 与 API 的 `STRIPE_MODE` 都为 `off`。默认配置，无外部支付。
2. **本地验签**。保持 `PARKING_MODE=nest`，两端支付模式改为 `mock`。用 `printf 'whsec_%s\n' "$(openssl rand -hex 32)"` 生成一次性测试值，只填入 API 的 `STRIPE_WEBHOOK_SECRET` 和 Web 服务端的 `AUTOSPACE_MOCK_WEBHOOK_SECRET`。重启两端，用成功按钮验证签名事件。取消或模拟失败会触发过期事件。只允许隔离实验使用，生产 API 拒绝此模式。
3. **Stripe 沙盒**。两端用 `test`，按[部署手册](deployment.md)配置测试凭据、Webhook 和两个含 `{CHECKOUT_ID}` 的回跳地址。Web 只展示受信任的测试结账链接，支付结果由 API 核实。没有沙盒凭据时保持前两种方式。

## 五、收尾验收与复习

| 本地实验             | 复现入口                                                                                                                  | 判据                                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| API 基础、权限与回滚 | `pnpm verify:api`，见[隔离脚本](../apps/api/scripts/verify-isolated.sh)                                                   | 空库应用 11 个迁移，schema 无漂移。验证认证、公司、库存、并发选位、支付去重、审核并发、任务竞争、错误注入后的状态与事件。 |
| 四角色浏览器联调     | `pnpm verify:web`，见[环境编排](../apps/web/scripts/verify-stack.mjs)与[浏览器用例](../apps/web/scripts/verify-roles.mjs) | 两条下单路径各自完成七步履约。验证跨公司、错密码、收据深链接、未审核隐藏、下架保留旧单、独立 Mock 与 API 离线。           |
| 工程检查             | `pnpm format:check`、`pnpm lint`、`pnpm typecheck`、`pnpm build`、`pnpm --filter @autospace/api build`                    | 根目录 lint、类型和构建指向 Web，API 构建用独立的 TypeScript 编译。                                                       |
| Docker 生产构建      | [部署手册](deployment.md)                                                                                                 | 数据库持久卷、迁移可重复执行、非 root 应用、运行账号权限、备份恢复，部署后的浏览器全流程。                                |

### 本次收尾记录（2026-12-12）

- **PASS** 独立 PostgreSQL 17 的 API 回归包含从第一课健康检查到第十二课配置与日志的实验。一次回滚探针在多次同步 Docker 调用后遇到连接重置，测试改用独立 HTTP 连接后全套复跑成功，未对业务写请求增加自动重试。
- **PASS** Chrome 中两种下单路径各使用五个独立会话，覆盖四类身份与另一家公司的经理。另测了纯 Mock 登录、搜索与退出，以及 Nest 离线时的错误显示。部署镜像用直接预约再跑一次，确认七条有序事件和最终状态。
- **PASS** Docker 单机演练覆盖空卷初始化、11 个迁移与重复执行、低权限读写、健康检查、备份和独立库恢复。临时容器、卷和演练凭据已清理。
- **注意** 查询包含多层关联时，当前 Prisma PostgreSQL 适配器 7.10.1 与 pg 8.23.1 触发过同一连接并行查询的弃用警告。调用栈位于 `PgTransaction.performIO`，本轮断言通过。升级 pg 9 前需复核适配器兼容性并重跑收据与分页测试。
- **NOT RUN** 未连接外部 Stripe 沙盒或进行真实收款，未部署公网域名、配置证书或验证多实例与负载能力。

### 上线前仍需完成的工作

为实际环境准备域名、HTTPS、受控运营账号、限流和告警，评估 JWT 刷新与主动撤销。支付只支持直接预约、本地模拟和测试凭据。真实收款还要处理长时间待支付订单的主动对账、退款与异常补偿。现有占位释放依赖可信过期事件，不能只靠支付页关闭或本地时钟判断。

### 三个独立练习

- 把两个顾客的浏览器都停在同一份低价报价上。第一人买走唯一低价位后，第二人确认时应看到重新报价或无库存。写出防止错误收费与防止重复占位的两处不同判断。
- 在隔离脚本中阅读 [入场回滚用例](../apps/api/scripts/verify-visit-db.mjs)，解释为什么需要同时核对订单、事件和再次重试。故障注入只在临时库做。
- 在 [运营适配器](../apps/web/src/lib/parking/nest-operations.ts) 找到 `recordVisit`，由前端按钮一路追到 `advance`。尝试说明哪一层处理参数，哪一层处理公司边界，哪一层保证只有一条事件。
