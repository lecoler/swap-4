# W 文档入口

更新时间：2026-08-14

本目录只保留当前有效的规则、状态、开发索引、专项规范、安全记录和后端交付
契约。Robinhood Chain 主网接入与静态 JSON 文本国际化 v2 前端计划已经完成实现并删除，
稳定结论已归入当前规则、状态和复用说明；当前保留 EVM Swap 内嵌持仓收益模块、RouteFi
账户动态税与实际到账保护、七链 Handler 现价精度迁移尾项、BSC FourMeme / Flap 内盘 BNB
买卖，以及 BSC Cheese Handler 接入开发计划。静态文本 v1、静态数据 IndexedDB 迁移仍是
两项有明确触发条件的兼容清理待办。
BSC Cheese 内盘已完成前端、迁移工具、部署前验收、P3 新 Handler 部署和 P4 固定充值；新地址已
通过链上 funded 只读验收，但尚未切换，生产 Handler 仍保持原地址。FourMeme / Flap BNB 双向内盘支持的
主网小额真实钱包验收也已由用户确认完成。旧计划和已完成清单原文由 Git 历史保存，不再作为
当前事实源。

## 推荐阅读顺序

1. [`project-rules.md`](project-rules.md)：不可突破的产品、架构与安全边界。
2. [`project-status.md`](project-status.md)：当前生产网络、功能和验收结论。
3. [`frontend-reuse-guide.md`](frontend-reuse-guide.md) 与
   [`ecosystem-runtime-boundary.md`](ecosystem-runtime-boundary.md)：前端目录、
   共享能力和运行时边界。
4. 按业务读取对应专项规范；新增 EVM 链时从
   [`evm-chain-integration-standard.md`](evm-chain-integration-standard.md)
   开始。

## 当前文档

| 分类 | 文档 | 用途 |
| --- | --- | --- |
| 项目治理 | [`project-rules.md`](project-rules.md) | 长期边界与禁止恢复的方向 |
| 项目治理 | [`project-status.md`](project-status.md) | 当前生产状态、功能范围与验收结论 |
| 项目治理 | [`todos.md`](todos.md) | 有明确触发条件、暂不能执行的后续清理事项 |
| 前端开发 | [`frontend-reuse-guide.md`](frontend-reuse-guide.md) | 目录、共享组件、hooks、工具与交易流程索引 |
| 前端开发 | [`ecosystem-runtime-boundary.md`](ecosystem-runtime-boundary.md) | App、EVM、Solana 与 shared 的加载边界 |
| 前端开发 | [`performance-budget.md`](performance-budget.md) | 当前构建基线、性能预算和测量方法 |
| 前端开发 | [`legacy-device-compatibility.md`](legacy-device-compatibility.md) | 旧移动浏览器支持基线、已验证故障经验、共享实现落点、排查流程与视觉回归矩阵 |
| 前端开发 | [`evm-chain-integration-standard.md`](evm-chain-integration-standard.md) | 新增 EVM 主网的参数、Handler、Profile、加载与验收准则 |
| 前端开发 | [`rpc-node-management.md`](rpc-node-management.md) | EVM RPC 录入、能力校验、测速与故障切换 |
| RouteFi | [`routefi-onchain-integration.md`](routefi-onchain-integration.md) | Onchain V1 询价、固定路线提交与 Handler 规则 |
| RouteFi | [`routefi-protocol-pool-display.md`](routefi-protocol-pool-display.md) | Route leg、venue、pool 与 poolId 展示规则 |
| 开发计划 | [`plans/evm-swap-holdings-profit-module-plan.md`](plans/evm-swap-holdings-profit-module-plan.md) | EVM Swap 内嵌持仓、成本账本、收益估算与买卖联动方案 |
| 开发计划 | [`plans/evm-account-aware-dynamic-output-protection-plan.md`](plans/evm-account-aware-dynamic-output-protection-plan.md) | RouteFi 用户态只读模拟、账户动态扣除、自动最低到账与授权顺序方案 |
| 开发计划 | [`plans/multichain-handler-price-precision-upgrade-plan.md`](plans/multichain-handler-price-precision-upgrade-plan.md) | 七链 Handler 高精度现价、部署、预充值、前端切换与旧主币提取顺序 |
| 开发计划 | [`plans/bsc-fourmeme-flap-native-bnb-trading-plan.md`](plans/bsc-fourmeme-flap-native-bnb-trading-plan.md) | BSC FourMeme / Flap 内盘募集币与 BNB 双向买卖、选币和单交易协议门槛 |
| 开发计划 | [`plans/bsc-cheese-handler-integration-plan.md`](plans/bsc-cheese-handler-integration-plan.md) | BSC Cheese 池识别、Handler 现价、Exact Input、新旧 Handler 迁移、稳定窗口与旧余额门禁 |
| 人工验收 | [`manual-verification/README.md`](manual-verification/README.md) | 当前人工验收状态与新增清单规则 |
| 安全记录 | [`audits/base-handler-predeploy-audit.md`](audits/base-handler-predeploy-audit.md) | Base Handler 安全发现、修复和残余风险 |
| 安全记录 | [`audits/arbitrum-handler-predeploy-audit.md`](audits/arbitrum-handler-predeploy-audit.md) | Arbitrum One Handler 候选、部署与 funded 门禁记录 |
| 后端交付 | [`backend/README.md`](backend/README.md) | 后端交付入口 |
| 后端交付 | [`backend/static-json-data-backend-integration.md`](backend/static-json-data-backend-integration.md) | Manifest、Token List、Ranking、Banner 与公告发布契约 |
| 后端交付 | [`backend/static-json-content-i18n-v2.md`](backend/static-json-content-i18n-v2.md) | Ranking 与 Announcements 静态文本国际化 v2 接口和数据契约 |
| 后端交付 | [`backend/token-list-v2-routing.md`](backend/token-list-v2-routing.md) | EVM Token List `v2Routing` 字段、校验、发布与回滚契约 |

## 本次整理后的目录状态

- `plans/` 中的 Ethereum、Arbitrum One、PGP、X Layer、BSC V2 子母代币、
  Robinhood Chain 主网接入和静态 JSON 文本国际化 v2 前端计划均已完成并删除；稳定结论已归入
  当前规则、状态和专项规范。
- `plans/` 当前保留尚未实施或仍有后续阶段的
  [`evm-swap-holdings-profit-module-plan.md`](plans/evm-swap-holdings-profit-module-plan.md)、
  [`evm-account-aware-dynamic-output-protection-plan.md`](plans/evm-account-aware-dynamic-output-protection-plan.md)、
  [`bsc-fourmeme-flap-native-bnb-trading-plan.md`](plans/bsc-fourmeme-flap-native-bnb-trading-plan.md)，
  [`bsc-cheese-handler-integration-plan.md`](plans/bsc-cheese-handler-integration-plan.md)，
  以及已经完成前端切换但仍停在旧主币提取强制停点的
  [`multichain-handler-price-precision-upgrade-plan.md`](plans/multichain-handler-price-precision-upgrade-plan.md)。
  这些计划不代表未记录的生产能力，也不构成任何链上交易授权。
- `todos.md` 当前登记静态文本 v1 与静态数据 IndexedDB 迁移兼容清理；未满足各条目中的版本和数据条件前不得执行。
- `manual-verification/` 当前只保留 Robinhood 的真实写入与生产发布验收项；代码实现
  完成不等同于仓库已经取得外部签名交易和线上发布证据。
- 公告后端增量计划已被统一静态 JSON 发布契约吸收并删除。
- Token List `v2Routing` 文档由一次性升级说明收敛为持续发布契约。

## 维护规则

- 当前行为的事实优先级为：代码与配置、自动化测试、`project-rules.md`、
  `project-status.md`、专项规范；Git 历史只用于追溯。
- 功能状态变化时直接更新 `project-status.md`，不要建立逐任务完成流水。
- `plans/` 只用于用户明确要求保留且尚未实施的计划；完成后删除计划并把稳定
  结论归入当前文档。
- `todos.md` 只记录已有明确触发条件、当前尚不能执行的清理事项；条件满足并完成清理后
  删除对应条目。
- 自动化无法覆盖的真实钱包、真实 App、链上写入或真实样本验收统一进入
  `manual-verification/`；完成后删除清单并汇总结论。
- 新增共享组件、hook、工具或流程入口时更新 `frontend-reuse-guide.md`。
- 旧设备问题确认根因并修复后，必须把可复用故障模式、共享落点和新增门禁归入
  `legacy-device-compatibility.md`，不得只在任务总结或 `project-status.md` 留一次性记录。
- 性能文档只保留最近一次可复现结果，历史测量从 Git 或本地 `.tmp` 查询。
- 直接交付后端的当前契约只放在 `backend/`，已完成的增量计划不长期保留。
