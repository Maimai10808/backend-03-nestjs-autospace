# Autospace Lab

[Engineering Lab](https://github.com/Maimai10808/engineering-lab) · BACKEND-03 · `backend-03-nestjs-autospace`

停车预约与车库运营工作台。Next.js 支持顾客、车库经理、代泊员和平台管理员四种角色。通过服务端 `ParkingAdapter` 选择独立演示或 NestJS + Prisma + PostgreSQL，网页路由保持一致。

[第 12–13 课学习指南](docs/learning-guide.md) · [接口与权限矩阵](docs/api-contract.md) · [Docker 部署与恢复](docs/deployment.md) · [第 1–11 课 API 实验](apps/api/README.md)

## 真实联调

需要 Node.js 24、pnpm 12.3.4 和 Docker。首次使用先在根目录执行 `pnpm install --frozen-lockfile`，再按 [API 本地启动](apps/api/README.md#本地启动) 创建独立密钥、启动 PostgreSQL、应用迁移、写入演示账号并启动 API。保留 API 终端，另开终端运行以下命令。

```sh
pnpm dev:nest
```

打开 [工作台](http://127.0.0.1:3208/login)。默认访问本机 3118 的 NestJS，直接预约且不收款。要修改地址或切换支付模式，将 [Web 模板](apps/web/.env.example) 复制到 `apps/web/.env.local`，保持两端支付开关一致并重启服务。已配置 `PARKING_MODE=nest` 时，`pnpm dev` 同样连接真实 API。开发环境的 [Swagger](http://127.0.0.1:3118/docs) 仅列出 REST 路由，业务查询使用 [GraphQL](docs/api-contract.md)。

**首次真实搜索为空是正常现象。** 种子只提供两个公司和七个运营账号。用 `aria@autospace.test` 新建车库，切换 `mina@autospace.test` 审核上架，再注册顾客搜索和预约。两个运营账号使用本机 `AUTH_SEED_PASSWORD`。双程代泊需要同公司的 `jules@autospace.test`，操作顺序见[学习指南](docs/learning-guide.md)。公开环境不要导入演示账号。

### 一键复验

开发库和 API 可以保持关闭。两条命令依次运行，各自创建一次性 PostgreSQL、应用全部迁移、构建并启动 API，结束后清理临时服务。浏览器验收还会构建 Next.js，默认使用已安装的 Google Chrome。也可先运行 `pnpm --filter @autospace/web exec playwright install chromium` 再用 `PLAYWRIGHT_CHANNEL=chromium pnpm verify:web`。请勿与同一目录的 `pnpm build` 并发。

```sh
pnpm verify:api
pnpm verify:web
```

生产构建可按 [Compose 手册](docs/deployment.md) 独立启动数据库、一次性迁移、API 和 Web。默认仅在本机发布端口，不含公网域名或真实收款。

## 独立 Mock 启动

使用 Node.js 24 和 pnpm 12.3.4。在仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
PARKING_MODE=mock pnpm dev
```

打开 [http://127.0.0.1:3208](http://127.0.0.1:3208)。首页可直接查找车库，受保护入口会提示选择演示账号。安装完成后，运行工作台仅使用本地资源。支付、登录、地图和图片都由本地演示数据或界面模拟。

| 演示账号 | 角色与范围 |
| --- | --- |
| Maya Chen、Noah Williams | 顾客，各自管理自己的预约 |
| Aria Patel | Harbor Parking Co. 车库经理 |
| Drew Wilson | Civic Garage Group 车库经理 |
| Nina Park | 尚未加入公司的经理，用于测试创建公司 |
| Jules Rivera、Jamie Torres | Harbor Parking Co. 代客泊车人员 |
| Sam Reed | Civic Garage Group 代客泊车人员 |
| Mina Ito | 平台管理员，可核验车库 |

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm start
```

`pnpm start` 使用生产构建。开发和生产启动命令均使用本机 3208 端口，切换启动模式时先停止原进程。

`pnpm format` 在工作区统一格式化代码和配置，`pnpm format:check` 检查格式。

## 浏览器验收

以下手动步骤适用于独立 Mock。真实环境增加上架门槛和报价确认，使用 [Playwright 场景](apps/web/scripts/verify-roles.mjs) 复验。

1. 在 **Find parking** 选择车库片区、车型和时段，检查列表及地图点位。刷新带查询参数的 URL，确认能恢复筛选。
2. 以 Maya 登录，选车库并填写车牌和电话，进入 **Mock checkout**。模拟支付失败后返回重试，确认订单后在 **My bookings** 刷新并核对价格、分配车位和状态。
3. 同时用另一浏览器会话以 Aria 登录，打开同一车库订单。在 **Garage bookings** 完成入场和出场，回到顾客端刷新时间线。Drew 无权读取 Harbor Parking Co. 的车库管理页。
4. 用 Nina 创建公司和车库，配置两批不同车型的车位，再增加一批车位。顾客可以通过新片区筛选找到车库。以 Mina 核验或撤销核验，刷新顾客页检查标记。
5. 创建一笔带取车与归还的预约。用 Jules 领取取车任务，并使用顾客订单显示的六位交接码确认取车。经理确认入场后才可领取归还任务。经理办理出场后才能确认归还。用 Jamie 检查同一个取车任务只能被领取一次，用 Sam 检查跨公司任务不可见。
6. 用两个顾客在相同时间下单 Harbor Point Garage 的同一车型。该车库只种下一个轿车位，重叠时段只能成功预约一笔。失败或重复操作应保持库存和时间线一致。

## 业务契约

- [ParkingAdapter](./apps/web/src/lib/parking/adapter.ts) 集中定义搜索、报价、结账、预约、公司管理、代泊与核验。Server Components 读取，Server Actions 验证输入和身份后写入。
- [共享类型](./packages/types/src/index.ts) 独立于 HTTP 和 GraphQL。金额单位为美分。表单和订单按车库所在地的太平洋时间显示，数据层以带时区的时间戳比较区间，结束时刻可紧接下一笔预约。
- [Mock 数据](./apps/web/src/lib/parking/mock.ts) 存放在单个 Node 进程里。刷新页面、切换角色和正常导航保留记录。重启 Web 进程恢复种子。角色身份与数据作用域由服务端检查。
- [NestJS API](./apps/api/README.md) 已实现会话、公司权限、车库库存与审核、搜索、预约、Stripe Checkout、车辆出入场和分程代泊。API 只允许公开搜索和新订已上架车库。独立 Mock 的核验仅影响标记。启动 API 后用 `pnpm dev:nest` 切换工作台的数据源，连接失败不会回退到演示数据。
- [第十一课的 GraphQL 查询](./apps/api/README.md#第十一课验收--graphql-查询体系与接口补全) 支持顾客预约、经理订单、公开车库详情、区域和服务端报价。[查询文档](./apps/api/scripts/operations.graphql) 包含五个可复用的操作。
- 安装依赖并启动 Docker 后，运行 `bash apps/api/scripts/verify-isolated.sh --queries` 可在临时 PostgreSQL 上验证查询权限、分页、报价和 SQL 次数。使用 `--admin` 验证审核和下架并发，使用 `--all` 运行 API 回归和工程化检查。

课程参考 [Autospace 上集](https://www.youtube.com/watch?v=iOWWmfMRqs0) · [Autospace 下集](https://www.youtube.com/watch?v=HBbRaWVnynI) · [课程固定源码](https://github.com/karthickthankyou/autospace-workshop/tree/7f7ec21ca7e82be4b87942cf09dfea34d3bcbbe4)
