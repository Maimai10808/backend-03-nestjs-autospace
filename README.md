# Autospace Lab

本地停车预约与车库运营工作台。一个 Next.js 应用提供顾客、车库经理、代客泊车人员和平台管理员四个入口。所有角色操作同一份可读写 Mock，通过统一的服务端适配器访问。

## 启动

使用 Node.js 24 和 pnpm 12.3.4。在仓库根目录执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm dev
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
- [NestJS API](./apps/api/README.md) 已实现会话、公司权限、车库库存与审核、搜索、预约、Stripe Checkout、车辆出入场和分程代泊。API 只允许公开搜索和新订已上架车库。Web 仍使用独立 Mock，核验只影响标记，启动 API 不会切换工作台的数据源。
- [第十一课的 GraphQL 查询](./apps/api/README.md#第十一课验收--graphql-查询体系与接口补全) 支持顾客预约、经理订单、公开车库详情、区域和服务端报价。[查询文档](./apps/api/scripts/operations.graphql) 包含五个可复用的操作。
- 安装依赖并启动 Docker 后，运行 `bash apps/api/scripts/verify-isolated.sh --queries` 可在临时 PostgreSQL 上验证查询权限、分页、报价和 SQL 次数。使用 `--admin` 验证审核和下架并发，使用 `--all` 回归第五至十一课。

课程参考 [Autospace 上集](https://www.youtube.com/watch?v=iOWWmfMRqs0) · [Autospace 下集](https://www.youtube.com/watch?v=HBbRaWVnynI) · [课程固定源码](https://github.com/karthickthankyou/autospace-workshop/tree/7f7ec21ca7e82be4b87942cf09dfea34d3bcbbe4)
