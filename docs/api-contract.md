# Autospace Lab · NestJS 与 Next.js 接口交接

从顾客预约一辆车开始联调。先查公开车库与空位，再用顾客身份报价。根据支付模式选择一种下单方式。拿到 `bookingId` 后，用顾客、经理、代泊员分别查看同一单，核对每一步的状态和时间线。本文覆盖 9 条 REST 路由、19 个 GraphQL Query 和 8 个 Mutation。

## 1. 请求入口与身份

- Nest 本地默认地址为 `http://127.0.0.1:3118`，路由直接从根路径开始。开发环境在 [Swagger UI](http://127.0.0.1:3118/docs) 试调 REST，或从 [OpenAPI JSON](http://127.0.0.1:3118/docs-json) 取契约。`SWAGGER_ENABLED` 默认在生产关闭。
- GraphQL 使用 `POST /graphql`，`Content-Type: application/json`，请求体为 `{query, variables, operationName?}`。一次请求包含多条具名操作时指定 `operationName`。生产关闭 introspection。下文的 `!` 表示非空，`?` 是说明文字中的可选标记。
- 两种接口都用 `Authorization: Bearer <accessToken>`。JWT 有效期 15 分钟。受保护操作会根据令牌中的身份重新查用户和角色。`@Roles` 控制操作权限，Service 再按本人或公司归属过滤。
- API 的 `CORS_ORIGINS` 接受逗号分隔的精确来源，默认空。Next 服务端到 Nest 的请求无需浏览器跨域授权。跨域配置不能替代角色和资源检查。

实现入口见 [启动与 Swagger](../apps/api/src/main.ts)、[运行配置](../apps/api/src/platform/environment.ts)、[GraphQL 模块](../apps/api/src/app.module.ts)、[认证 Guard](../apps/api/src/auth/auth.guard.ts)。

### 权限矩阵

所有角色均可使用公开接口。表里的角色表示执行受保护操作所需的身份，平台管理员没有隐式的经理或顾客权限。

| 身份           | 允许读取                                        | 允许写入                                       | 边界                                     |
| -------------- | ----------------------------------------------- | ---------------------------------------------- | ---------------------------------------- |
| 访客           | 健康、API 信息、已上架车库及空位、支付返回提示  | 注册顾客、登录                                 | 注册不能指定运营角色                     |
| 所有已登录用户 | `/auth/me`、`me`                                | —                                              | 令牌过期后重新登录                       |
| `customer`     | 报价、本人的 Checkout、预约、时间线、可用交接码 | 直接下单或创建 Checkout                        | 顾客身份取自 JWT，不能替别人下单         |
| `manager`      | 本公司、成员、车库、订单、时间线                | 创建并绑定公司、建车库、加车位、记录入场和出场 | 经理没有审核权限。公司范围由成员关系确定 |
| `valet`        | 本公司开放任务和本人已领取任务                  | 领取和完成任务                                 | 完成要求本人已领取且交接码正确           |
| `admin`        | `adminMe`、跨公司车库清单、详情和审核记录       | 审核上架、下架                                 | 无权冒充经理执行出入场                   |
| Stripe 回调    | —                                               | 仅签名有效且匹配本地 Checkout 的事件可推进状态 | 使用原始请求体验签，独立于用户身份       |

### 先分清几个 ID

`user.id`、`company.id`、`garage.id`、`slot.id`、`booking.id` 和本地 `checkout.id` 都用 UUID。顾客选择车库、车型和时间，服务端分配 `slotId`。代泊任务用 `(bookingId, leg)` 定位。支付页路径用本地 `checkout.id`，预约详情路径用 `bookingId`。Stripe 的 `sessionId` 是另一串以 `cs_test_` 开头的外部标识。

支付请求体里的 `requestId` 由调用方生成，用来重复提交同一个付款意图。响应头 `X-Request-Id` 由 API 为每次 HTTP 请求单独生成，用来查日志。重试同一笔付款时，前者保持不变，后者会变化。

## 2. 全部 REST 路由

| 方法与路径                  | 身份和输入                                      | 成功响应及边界                                                                    |
| --------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET /health/live`          | 公开                                            | `200 {status:"ok"}`，只检查进程                                                   |
| `GET /health/ready`         | 公开                                            | `200 {status:"ok"}`，数据库 `SELECT 1` 失败返回 `503`。迁移版本需另外核对         |
| `POST /auth/register`       | 公开，`{name,email,password}`                   | `201 CurrentUser`，邮箱冲突 `409`。注册后仍需登录                                 |
| `POST /auth/login`          | 公开，`{email,password}`                        | `200 {accessToken}`，凭据错误 `401`                                               |
| `GET /auth/me`              | 任意已登录用户                                  | `200 CurrentUser`                                                                 |
| `POST /stripe/checkouts`    | 顾客，预约输入再加 `requestId: UUID`，见第 4 节 | `201 Checkout`，相同意图可复用。关闭支付时不可新建                                |
| `GET /stripe/checkouts/:id` | 顾客，本地 Checkout UUID                        | `200 Checkout`，他人的记录返回 `404`                                              |
| `GET /stripe/return`        | 公开                                            | `200 {message}`，只提示查看订单                                                   |
| `POST /stripe/webhook`      | Stripe 原始 JSON 字节与 `Stripe-Signature` 头   | `200 {received:true}`，忽略的事件也可能收到此响应。签名无效 `400`，支付关闭 `503` |

`CurrentUser` 包含 `id, email, name, role`。注册名去空格后 1–80 字符，邮箱规范化为小写，最长 254 字符。密码 12–72 字符且 UTF-8 最多 72 字节。额外字段如 `role` 会被拒绝。

`Checkout` 包含 `id, bookingId, sessionId, url, status, totalCents, currency`。`status` 对应预约状态。`sessionId` 和 `url` 可以为空。仅在待付款且未过本地截止时间时才可能返回支付链接。

源码见 [健康检查](../apps/api/src/health.controller.ts)、[认证 Controller](../apps/api/src/auth/auth.controller.ts)、[凭据校验](../apps/api/src/auth/auth.input.ts)、[Stripe Controller](../apps/api/src/stripe/stripe.controller.ts)、[OpenAPI 字段](../apps/api/src/platform/swagger.ts)。

## 3. 全部 GraphQL 根操作

### 身份、公司、车库与审核

| 操作                                                                     | 身份   | 返回与行为                                                                                           |
| ------------------------------------------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------- |
| Query `apiInfo`                                                          | 公开   | `ApiInfo {name}`，读取实验库信息                                                                     |
| Query `me`                                                               | 已登录 | `CurrentUser`                                                                                        |
| Query `adminMe`                                                          | 管理员 | `CurrentUser`，可用于确认平台权限                                                                    |
| Query `myCompany`                                                        | 经理   | `Company`，未绑定返回 `null`                                                                         |
| Query `company(id: ID!)`                                                 | 经理   | 本公司的 `Company`，越界返回 `null`                                                                  |
| Mutation `createCompany(input: CreateCompanyInput!)`                     | 经理   | `{name}` 取 2–75 字符。返回 `Company {id name members {id name role}}`，同一经理重复绑定冲突         |
| Query `myGarages`                                                        | 经理   | `[Garage]`，含未上架车库                                                                             |
| Query `myGarage(id: ID!)`                                                | 经理   | `Garage`，无权访问或不存在返回 `null`                                                                |
| Mutation `createGarage(input: CreateGarageInput!)`                       | 经理   | 返回新 `Garage`。从当前经理查公司，车库、地址和首批车位一起提交，初始 `verified=false`               |
| Mutation `addSlots(garageId: ID!, batch: SlotBatchInput!)`               | 经理   | 追加一批车位后返回 `Garage`，跨公司返回 `NOT_FOUND`                                                  |
| Query `adminGarages(skip: Int! = 0, take: Int! = 20, verified: Boolean)` | 管理员 | `{total items {id name companyName slotCount verified}}`。省略筛选取全部，`false` 包含待审核与已下架 |
| Query `adminGarage(id: ID!)`                                             | 管理员 | `AdminGarageDetail`，在 `Garage` 上增加最近 20 条 `reviews {verified adminName reviewedAt}`          |
| Mutation `setGarageVerified(garageId: ID!, verified: Boolean!)`          | 管理员 | 返回 `AdminGarage` 摘要。同一目标状态重复提交不新增审核记录                                          |

`CreateGarageInput` 需要 `name`（2–75 字符）、`address`（2–160）、`zone`（2–60）、`latitude`、`longitude`、`slots`（1–20 批），可选 `description`（最多 400）。每个 `SlotBatchInput` 需要车型 `type`、`count`（1–100）与非负整数 `hourlyRateCents`，可选正整数 `lengthCm, widthCm, heightCm`。车型枚举为 `CAR, HEAVY, BIKE, BICYCLE`。`Garage` 返回 `id, companyId, verified`、上述基本资料和逐个展开的 `slots {id type hourlyRateCents lengthCm widthCm heightCm}`。

查源入口为 [API 信息](../apps/api/src/api-info.resolver.ts)、[用户](../apps/api/src/auth/auth.resolver.ts)、[公司](../apps/api/src/companies/companies.resolver.ts)、[车库](../apps/api/src/garages/garages.resolver.ts)、[车库输入校验](../apps/api/src/garages/garage.input.ts)、[审核](../apps/api/src/garages/admin-garages.resolver.ts)。

### 搜索、报价与订单

| 操作                                                                   | 身份 | 返回与行为                                                                                                                       |
| ---------------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------- |
| Query `garageAreas`                                                    | 公开 | 上架车库的去重区域名 `[String]`                                                                                                  |
| Query `searchGarages(input: GarageSearchInput!)`                       | 公开 | `[GarageSearchResult]`，最多 50 家符合条件且有空位的上架车库                                                                     |
| Query `publicGarage(id: ID!, startsAt: String!, endsAt: String!)`      | 公开 | `PublicGarage`，比搜索结果多 `supportedTypes`。满位时仍可读详情，`availability=[]`。未上架返回 `NOT_FOUND`                       |
| Query `quoteBooking(input: QuoteInput!)`                               | 顾客 | `BookingQuote`，按当时空位算价，查询不占位                                                                                       |
| Mutation `createBooking(input: CreateBookingInput!)`                   | 顾客 | 仅支付关闭时可用，返回 `Booking {id garageId slotId customerId type startsAt endsAt hourlyRateCents totalCents currency status}` |
| Query `myBookings(skip: Int! = 0, take: Int! = 20)`                    | 顾客 | `BookingPage`，只列本人已确认及后续状态的订单                                                                                    |
| Query `companyBookings(skip: Int! = 0, take: Int! = 20, garageId: ID)` | 经理 | `BookingPage`，可按本公司车库过滤，传入越界车库返回 `NOT_FOUND`                                                                  |
| Query `myBooking(id: ID!)`                                             | 顾客 | 本人的 `BookingReceipt`，包括待付款和已过期。越界返回 `NOT_FOUND`                                                                |

`GarageSearchInput` 必填 `startsAt, endsAt`，可选 `zone, type, maxHourlyRateCents, bounds {north south east west}`。搜索结果含 `id, name, description, address, zone, latitude, longitude, verified` 与按车型聚合的 `availability {type count hourlyRateCents}`，价格取该组可用车位最低价。

分页统一使用偏移量 `skip >= 0` 和条数 `1 <= take <= 50`。订单列表按 `startsAt DESC, id DESC` 排序，`BookingPage` 返回 `total, items`。每项可选 `id, garageId, garageName, type, customerName, vehiclePlate, status, startsAt, endsAt, hourlyRateCents, totalCents, hasPickup, hasDropoff, timeline`。列表排除 `PENDING_PAYMENT` 和 `EXPIRED`，隐藏电话与交接地址。顾客详情包含 `id, garageId, garageName, type, vehiclePlate, status, startsAt, endsAt, quote, pickupLocation, dropoffLocation, timeline`。

阅读 [公开搜索](../apps/api/src/garage-search/garage-search.resolver.ts)、[预约写入](../apps/api/src/bookings/bookings.resolver.ts)、[订单查询](../apps/api/src/bookings/booking-queries.resolver.ts) 和 [列表服务](../apps/api/src/bookings/booking-queries.service.ts) 时，重点看列表服务如何在同一 `RepeatableRead` 快照中获取总数和数据页。服务按当前页预约 ID 批量读代泊任务与事件，再由 `@ResolveField` 从父对象返回 `garageName` 和 `timeline`，避免每行额外查库。

### 履约、时间线与交接

| 操作                                                                        | 身份                 | 返回与行为                                                                                                              |
| --------------------------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Query `bookingProgress(bookingId: ID!)`                                     | 顾客本人、本公司经理 | `BookingProgress {id status timeline {id step status occurredAt actorName}}`，按步骤升序，系统事件允许 `actorName=null` |
| Mutation `recordVisit(bookingId: ID!, action: VisitAction!)`                | 经理                 | `CHECK_IN` 入场，`CHECK_OUT` 出场。返回 `BookingProgress`                                                               |
| Query `valetTasks`                                                          | 代泊员               | `[ValetTask]`，按计划时间排序，含本人已领取和已完成任务                                                                 |
| Mutation `claimValetTask(bookingId: ID!, leg: ValetLeg!)`                   | 代泊员               | 返回 `ValetTask`，同一程并发领取仅一人成功                                                                              |
| Query `handoffCode(bookingId: ID!, leg: ValetLeg!)`                         | 顾客                 | 本单当前可交接的一程，返回六位字符串。缺少该程返回 `NOT_FOUND`，时机不符返回 `CONFLICT`                                 |
| Mutation `completeValetTask(bookingId: ID!, leg: ValetLeg!, code: String!)` | 已领取的代泊员       | 返回 `ValetTask`，领任务的人不匹配或交接码错误返回 `FORBIDDEN`                                                          |

`ValetTask` 包含 `bookingId, leg, location, garageName, scheduledAt, status, bookingStatus, assignedToMe`。任务状态为 `AVAILABLE → ASSIGNED → COMPLETED`。`leg` 取 `PICKUP` 或 `RETURN`，分别以开始和结束时间作为计划时间。

| 预约路径     | 从左到右的合法状态                                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| 顾客自行停车 | `BOOKED → CHECKED_IN → CHECKED_OUT`                                                                                    |
| 代客取车     | 在 `BOOKED` 后插入 `VALET_ASSIGNED_FOR_CHECK_IN → VALET_PICKED_UP`，完成交接后经理才能入场                             |
| 代客还车     | 在 `CHECKED_IN` 后先进入 `VALET_ASSIGNED_FOR_CHECK_OUT`，经理出场到 `CHECKED_OUT`，代泊员完成交接后到 `VALET_RETURNED` |

两程可以单选或同时选择。取车码在代泊员领取后可读，还车码等经理记录出场后可读。任务写入、预约推进和时间线追加在同一事务中，跳步、重复操作或并发竞争失败时不推进。详见 [入出场](../apps/api/src/bookings/visits.resolver.ts)、[任务接口](../apps/api/src/bookings/valet.resolver.ts)、[领取与交接](../apps/api/src/bookings/valet.service.ts)、[状态转换与事务](../apps/api/src/bookings/booking-flow.ts)。

## 4. 报价、下单与 Stripe 边界

### 同一份输入如何复用

1. `QuoteInput` 提交 `garageId, type, startsAt, endsAt`，以及可选的 `pickupLocation, dropoffLocation`（每个最多 160 字符）。时间为带 `Z` 或偏移量的 ISO 字符串，最多毫秒精度。下单开始时间必须在未来，结束晚于开始。
2. `BookingQuote` 返回 `hourlyRateCents, parkingCents, pickupCents, dropoffCents, totalCents, currency`。金额单位为美元分。停车费按实际毫秒折算，向上取整到分。每个非空代泊地址加 700 分。例如每小时 500 分，停 90 分钟加一程取车，共 1450 分。
3. 在报价输入上增加 `vehiclePlate`（1–16 字符）、`phone`（7–24 字符）即 `CreateBookingInput`。建议带上报价的 `expectedTotalCents`。服务端按时价和车位 ID 排序重新选位、计算价格，金额变化时返回 `CONFLICT`，前端重新报价并请顾客确认。
4. 车位按 `[startsAt, endsAt)` 判断重叠，上一单结束时下一单可立即开始。数据库排斥约束兜底，冲突后可重选备用车位。`PENDING_PAYMENT` 已占位，`EXPIRED` 释放，提前出场仍按原预约区间计算。车库下架后停止公开展示和新预约，既有订单仍可履约。

见 [输入](../apps/api/src/bookings/booking.input.ts)、[计价](../apps/api/src/bookings/booking-pricing.ts)、[可用性](../apps/api/src/parking/availability.ts)、[并发选位](../apps/api/src/bookings/bookings.service.ts)。

### 两端支付配置必须一致

| API `STRIPE_MODE` 与 Web `AUTOSPACE_CHECKOUT_MODE` | 下单方式                                    | 联调边界                                                                                                           |
| -------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `off`                                              | GraphQL `createBooking` 直接进入 `BOOKED`   | 不扣款。没有 Checkout 幂等键，超时先查本人订单，避免盲目重试                                                       |
| `mock`                                             | REST `POST /stripe/checkouts`，本地签名回调 | 仅限隔离实验。Web 服务端 `AUTOSPACE_MOCK_WEBHOOK_SECRET` 与 Nest `STRIPE_WEBHOOK_SECRET` 一致。生产 API 禁止该模式 |
| `test`                                             | 同一个 REST 入口，跳转 Stripe 测试结账页    | 使用 `sk_test_` 测试密钥与对应 webhook 签名密钥。当前实现不支持真实收款                                            |

启用支付后调用 `createBooking` 会收到 `FORBIDDEN`。预约开始必须晚于 45 分钟支付窗口，金额在 50 至 99,999,999 分之间。按以下顺序确认付款。

1. 在 `CreateBookingInput` 上加 `requestId` 创建 Checkout。数据库先提交待付款预约和本地 Checkout，再调用支付网关。同一顾客用同一个 `requestId` 重试相同输入可复用结果，换了内容沿用旧键会返回 `409`。
2. 浏览器跳回应用后，通过 `GET /stripe/checkouts/:id` 查询。回跳和取消页面都不能确认支付。若要回到对应的 Web 付款页，将 API 的 `STRIPE_SUCCESS_URL`、`STRIPE_CANCEL_URL` 设置为 Web 绝对地址加 `/checkout/{CHECKOUT_ID}`。本地记录占位符 `{CHECKOUT_ID}` 和 Stripe 的 `{CHECKOUT_SESSION_ID}` 分开处理。
3. Nest 用原始请求体验签，核对事件模式、Session、`metadata.checkoutId` 与 `client_reference_id`。`checkout.session.completed` 还需要已支付且美元金额匹配，才能将 `PENDING_PAYMENT → BOOKED` 并写首条时间线。`checkout.session.expired` 要求未付款，令 `PENDING_PAYMENT → EXPIRED`。
4. Checkout 行锁、事件 ID 去重和待付款状态检查共同防止重复确认。仅到达本地截止时间会让链接不可用，库存释放仍依赖过期回调。若长期停留待付款，检查回调投递与本地记录，不能仅凭回跳页手动标记成功。

实现见 [网关](../apps/api/src/stripe/stripe.gateway.ts)、[幂等与回调事务](../apps/api/src/stripe/stripe.service.ts)、[Next 顾客适配器](../apps/web/src/lib/parking/nest-customer.ts)。

## 5. 错误与排查

REST 失败体为 `{statusCode, code, message, requestId}`，`message` 可能为字符串数组。GraphQL 即使 HTTP 200 也要先检查 `errors[]`。Resolver 异常使用 `errors[].extensions.code` 和 `errors[].extensions.requestId`。解析和校验错误可能在进入 Resolver 前发生，此时用响应头 `X-Request-Id` 关联请求。

| REST 状态 | 错误码                                          | 前端处理                                                         |
| --------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| 400       | `BAD_REQUEST`                                   | 修正输入、UUID、时间范围或分页参数                               |
| 401       | `UNAUTHENTICATED`                               | 检查凭据或重新登录                                               |
| 403       | `FORBIDDEN`                                     | 检查角色、任务归属、交接码和下单模式                             |
| 404       | `NOT_FOUND`                                     | 资源不存在或当前账号不可见。可空的公司与车库查询另按 `null` 处理 |
| 409       | `CONFLICT`                                      | 重读价格、库存或最新状态，确认后再提交                           |
| 413       | `PAYLOAD_TOO_LARGE`                             | 缩小请求体                                                       |
| 500 / 503 | `INTERNAL_SERVER_ERROR` / `SERVICE_UNAVAILABLE` | 显示通用错误，保留请求 ID 供排查，写操作先查是否已成功           |

`GRAPHQL_PARSE_FAILED` 和 `GRAPHQL_VALIDATION_FAILED` 先核对查询文档、参数类型和字段名。请求日志按路由、状态、耗时与请求 ID 排查，避免记录令牌、电话、交接码和支付签名。见 [全局错误处理](../apps/api/src/platform/errors.ts)、[请求日志](../apps/api/src/platform/request-log.ts)、[Web 请求与错误映射](../apps/web/src/lib/parking/http.ts)。

## 6. Next.js 从哪里接入

复制 [Web 环境变量示例](../apps/web/.env.example) 到本地配置，设置 `PARKING_MODE=nest`、`AUTOSPACE_API_URL=http://127.0.0.1:3118`，两端支付模式先用 `off`。API 地址仅填服务端可达的 origin。缺省 `PARKING_MODE` 进入独立 Mock，数据和会话不会迁移。切换后重新启动 Web 并登录。

| 浏览器路径                                                        | 后端调用链                                             | 先读这里                                                                                                                 |
| ----------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `/login`                                                          | 可选注册 → 登录 → `/auth/me` → 设置 `autospace-access` | [会话 Actions](../apps/web/src/lib/parking/session-actions.ts)、[会话读取](../apps/web/src/lib/parking/session.ts)       |
| `/search`、`/garages/[garageId]`                                  | 区域、搜索、公开详情 → 报价 → 直接下单或 Checkout      | [顾客适配器](../apps/web/src/lib/parking/nest-customer.ts)、[顾客 Actions](../apps/web/src/features/customer/actions.ts) |
| `/checkout/[checkoutId]`、`/bookings`、`/bookings/[bookingId]`    | 本人 Checkout 状态、订单列表和详情、可用时查询交接码   | [顾客适配器](../apps/web/src/lib/parking/nest-customer.ts)                                                               |
| `/manager`、`/manager/garages/new`、`/manager/garages/[garageId]` | 公司归属、车库与车位、经理订单、记录入出场             | [运营适配器](../apps/web/src/lib/parking/nest-operations.ts)                                                             |
| `/admin`、`/admin/garages/[garageId]`、`/valet`                   | 车库审核或代泊任务领取和完成                           | [运营适配器](../apps/web/src/lib/parking/nest-operations.ts)                                                             |

[统一数据入口](../apps/web/src/lib/parking/adapter.ts) 根据 [模式配置](../apps/web/src/lib/parking/mode.ts) 选择实现。Nest 模式中由 Next 服务端读取 HttpOnly、SameSite=Lax、有效期 15 分钟的 Cookie，将 JWT 转为 Bearer，请求使用 `cache: "no-store"`。生产默认 Secure，纯 HTTP 回环实验才考虑 `AUTOSPACE_COOKIE_SECURE=false`。退出清除浏览器 Cookie，服务端暂无令牌撤销和刷新接口。支付签名密钥仅供服务端使用。

## 7. 可复制的本地验收请求

### 只读冒烟

先确认 Nest 与迁移已就绪。执行以下命令可以同时检验 HTTP、GraphQL 和公开数据。

```sh
API=http://127.0.0.1:3118
curl -i "$API/health/ready"
curl -i "$API/graphql" \
  -H 'Content-Type: application/json' \
  --data '{"query":"query Smoke { apiInfo { name } garageAreas }"}'
```

### 注册 → 登录 → 查询本人 → 搜索 → 报价

这个示例会在本地创建一个随机顾客，不创建预约，不打印密码或令牌。没有上架车位时先用经理建车库，再让管理员上架。失败时先看输出中的请求 ID。

```sh
node --input-type=module <<'NODE'
import { randomUUID } from 'node:crypto'
const origin = 'http://127.0.0.1:3118'
let token
async function call(path, body) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = 'Bearer ' + token
  const res = await fetch(origin + path, {
    method: body ? 'POST' : 'GET', headers,
    body: body ? JSON.stringify(body) : undefined
  })
  const data = await res.json()
  if (!res.ok || data.errors?.length) {
    console.error(res.headers.get('x-request-id'), data.errors ?? data)
    throw new Error('Request failed')
  }
  return data
}
const credentials = { email: randomUUID() + '@example.com', password: randomUUID() }
await call('/auth/register', { ...credentials, name: 'Lab customer' })
token = (await call('/auth/login', credentials)).accessToken
console.log(await call('/auth/me'))
const dates = {
  startsAt: new Date(Date.now() + 86400000).toISOString(),
  endsAt: new Date(Date.now() + 90000000).toISOString()
}
const { data } = await call('/graphql', {
  query: 'query Start($input: GarageSearchInput!) { me { id role } myBookings(take: 5) { total items { id status } } searchGarages(input: $input) { id name availability { type count } } }',
  variables: { input: dates }
})
console.log(data.me, data.myBookings)
const garage = data.searchGarages[0]
if (garage) {
  const input = { ...dates, garageId: garage.id, type: garage.availability[0].type }
  const result = await call('/graphql', {
    query: 'query Price($input: QuoteInput!) { quoteBooking(input: $input) { hourlyRateCents parkingCents totalCents currency } }',
    variables: { input }
  })
  console.log(garage.name, input, result.data.quoteBooking)
} else {
  console.log('No available garage in this window.')
}
NODE
```

### 经理查看订单和记录入场

使用经理身份，先运行 `Orders`，从本公司返回的记录中选取允许入场的订单。再单独运行 `CheckIn`，变量为 `{"bookingId":"替换为预约 UUID"}`。第二个操作会写入数据库，仅在实验库执行。检查返回的最后一条时间线与当前状态一致，再次入场应返回 `CONFLICT`。

```graphql
query Orders {
  companyBookings(skip: 0, take: 10) {
    total
    items {
      id
      garageName
      status
      hasPickup
      timeline {
        step
        status
        occurredAt
      }
    }
  }
}

mutation CheckIn($bookingId: ID!) {
  recordVisit(bookingId: $bookingId, action: CHECK_IN) {
    id
    status
    timeline {
      step
      status
      actorName
      occurredAt
    }
  }
}
```

需覆盖跨公司、并发、回滚和签名回调时，从仓库根目录运行 `bash apps/api/scripts/verify-isolated.sh --all`。工程化专项用 `--platform`，查询回归用 `--queries`，浏览器联调用 `pnpm verify:web`，它会先构建 Web 再执行 `--web`。依赖及执行范围以 [隔离脚本](../apps/api/scripts/verify-isolated.sh) 为准。部署与数据库迁移见 [部署说明](./deployment.md)。
