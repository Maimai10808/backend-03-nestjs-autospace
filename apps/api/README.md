# NestJS 接入位置

当前前端使用可写的本地 Mock。后续从 Web 的 [ParkingAdapter](../web/src/lib/parking/adapter.ts) 和 [共享类型](../../packages/types/src/index.ts) 对接 NestJS。

1. 先实现真实会话和公司成员权限，服务端从会话解析操作者。
2. 接入公司、车库、车位和可用量查询。保持车库、车型和时段的页面输入契约。
3. 接入报价、结账和预约。用 PostgreSQL 验证时段冲突和事务一致性，再接真实支付。
4. 接入入场、出场、代客任务、时间线和车库核验。状态变化和事件记录使用同一事务。
5. 按模块增加 HTTP Adapter，并用真实后端重复 [浏览器验收](../../README.md#浏览器验收)。
