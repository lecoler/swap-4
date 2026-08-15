# W 文档入口

更新时间：2026-08-15

本目录只保留当前有效的规则、状态、开发索引、专项规范、安全记录和后端交付契约。已经完成的
Robinhood、静态 JSON 文本国际化 v2、七链 Handler 现价精度迁移及 FourMeme / Flap BNB 双向内盘
计划均已删除，稳定结论归入当前规则、状态和复用说明；当前只保留 EVM Swap 内嵌持仓收益模块、
RouteFi 账户动态税与实际到账保护、已完成切换稳定确认和旧 Handler 提取的 BSC Cheese Handler，以及已完成代码与
只读验证、尚待真实钱包小额交易验收的 BSC 内盘聚合询价与交易接入。
静态文本 v1、静态数据 IndexedDB 迁移仍是两项有明确触发条件的兼容清理待办。

BSC Cheese 新 Handler `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309` 已完成部署、固定充值、
funded 只读验收、仓库 Profile 原子切换和本地真实 RPC 浏览器联调；用户于 2026-08-15 确认自
`2026-08-14T00:46:57+08:00` 切换后稳定运行无异常。切换前 Handler
`0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8` 的 `0.001 BNB` 已按新鲜预览独立授权提取，交易
`0x24650d74a85390e524e34566e9f402c157da247d35db8833ccae83c53fcf1536` 于 BSC block
`116066327` 成功确认，双 RPC 回读余额为零。正式发布和发布后生产只读回归仍需以独立外部证据为准。
旧计划和已完成清单原文由 Git 历史保存，不再作为当前事实源。

## 推荐阅读顺序

1. [`project-rules.md`](project-rules.md)：不可突破的产品、架构与安全边界。
2. [`project-status.md`](project-status.md)：当前生产网络、功能和验收结论。
3. [`frontend-reuse-guide.md`](frontend-reuse-guide.md) 与
   [`ecosystem-runtime-boundary.md`](ecosystem-runtime-boundary.md)：前端目录、
   共享能力和运行时边界。
4. 按业务读取对应专项规范或 `plans/` 中的当前计划；查询尚未实现功能的合约地址、ABI 与结构事实时
   使用 `references/`，不要把参考资料当作上线状态。
5. 新增 EVM 链时从
   [`evm-chain-integration-standard.md`](evm-chain-integration-standard.md)
   开始。

## 当前文档

| 分类 | 文档 | 用途 |
| --- | --- | --- |
| 项目治理 | [`project-rules.md`](project-rules.md) | 当前有效的长期边界、测试与维护规则 |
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
| 合约参考 | [`references/bsc-internal-market-aggregator/README.md`](references/bsc-internal-market-aggregator/README.md) | BSC 内盘聚合地址来源、ABI、结构、解释优先级与五样本主网只读验证记录 |
| 开发计划 | [`plans/evm-swap-holdings-profit-module-plan.md`](plans/evm-swap-holdings-profit-module-plan.md) | EVM Swap 内嵌持仓、成本账本、收益估算与买卖联动方案 |
| 开发计划 | [`plans/evm-account-aware-dynamic-output-protection-plan.md`](plans/evm-account-aware-dynamic-output-protection-plan.md) | RouteFi 用户态只读模拟、账户动态自动滑点、三级降级与授权顺序方案 |
| 实施验收 | [`plans/bsc-cheese-handler-integration-plan.md`](plans/bsc-cheese-handler-integration-plan.md) | BSC Cheese 当前实现边界、稳定确认及旧 Handler 独立提取审计记录 |
| 实施验收 | [`plans/bsc-internal-market-aggregator-integration-plan.md`](plans/bsc-internal-market-aggregator-integration-plan.md) | BSC 四内盘 Exact Input 聚合买卖、Exact Output 能力门禁、“币对”标签、自动化/只读结果与剩余真实钱包验收 |
| 人工验收 | [`manual-verification/README.md`](manual-verification/README.md) | 当前人工验收状态与新增清单规则 |
| 安全记录 | [`audits/base-handler-predeploy-audit.md`](audits/base-handler-predeploy-audit.md) | Base Handler 安全发现、修复和残余风险 |
| 安全记录 | [`audits/arbitrum-handler-predeploy-audit.md`](audits/arbitrum-handler-predeploy-audit.md) | Arbitrum One Handler 候选、部署与 funded 门禁记录 |
| 后端交付 | [`backend/README.md`](backend/README.md) | 后端交付入口 |
| 后端交付 | [`backend/static-json-data-backend-integration.md`](backend/static-json-data-backend-integration.md) | Manifest、Token List、Ranking、Banner 与公告发布契约 |
| 后端交付 | [`backend/static-json-content-i18n-v2.md`](backend/static-json-content-i18n-v2.md) | Ranking 与 Announcements 静态文本国际化 v2 接口和数据契约 |
| 后端交付 | [`backend/token-list-v2-routing.md`](backend/token-list-v2-routing.md) | EVM Token List `v2Routing` 字段、校验、发布与回滚契约 |

## 当前目录状态

- `plans/` 中的 Ethereum、Arbitrum One、PGP、X Layer、BSC V2 子母代币、Robinhood Chain、
  静态 JSON 文本国际化 v2、七链 Handler 现价精度迁移及 FourMeme / Flap BNB 双向内盘计划均已
  完成并删除；稳定结论已归入当前规则、状态和专项规范。
- `plans/` 当前保留尚未实施或仍有后续阶段的
  [`evm-swap-holdings-profit-module-plan.md`](plans/evm-swap-holdings-profit-module-plan.md)、
  [`evm-account-aware-dynamic-output-protection-plan.md`](plans/evm-account-aware-dynamic-output-protection-plan.md)、
  已完成代码与只读验证、仍待真实钱包小额交易验收的
  [`bsc-internal-market-aggregator-integration-plan.md`](plans/bsc-internal-market-aggregator-integration-plan.md)，
  以及已完成稳定确认和旧 Handler 独立提取、仍保留验收事实的
  [`bsc-cheese-handler-integration-plan.md`](plans/bsc-cheese-handler-integration-plan.md)。
  这些计划不代表未记录的生产能力，也不构成任何链上交易授权。
- `references/` 保存当前仍有查询价值的合约地址、ABI、结构与交接证据；它只描述技术资料，不代替
  `project-status.md` 的上线状态，也不构成实现或链上写入授权。
- `todos.md` 当前登记静态文本 v1 与静态数据 IndexedDB 迁移兼容清理；未满足各条目中的版本和数据条件前不得执行。
- `manual-verification/` 当前保留 Robinhood 的真实写入与生产发布验收、BSC 账户动态自动滑点的剩余
  验收，以及 BSC 内盘聚合的真实授权、固定 Route 交易、receipt 与撤销项目；已完成的双 RPC 只读
  结果归入参考资料和当前状态。代码实现完成不等同于仓库已经取得外部签名交易和线上发布证据。
- 公告后端增量计划已被统一静态 JSON 发布契约吸收并删除。
- Token List `v2Routing` 文档由一次性升级说明收敛为持续发布契约。

## 维护规则

- 当前行为的事实优先级为：代码与配置、自动化测试、`project-rules.md`、
  `project-status.md`、专项规范；Git 历史只用于追溯。
- 功能状态变化时直接更新 `project-status.md`，不要建立逐任务完成流水。
- `plans/` 只用于用户明确要求保留且尚未实施的计划；完成后删除计划并把稳定
  结论归入当前文档。
- `references/` 只保存当前可复用的外部/合约事实与原始 ABI；业务决定写入规则或计划，功能状态写入
  `project-status.md`。资料失效或被新版替代时，同一任务内更新索引并清理旧版本。
- `todos.md` 只记录已有明确触发条件、当前尚不能执行的清理事项；条件满足并完成清理后
  删除对应条目。
- 自动化无法覆盖的真实钱包、真实 App、链上写入或真实样本验收统一进入
  `manual-verification/`；完成后删除清单并汇总结论。
- 新增共享组件、hook、工具或流程入口时更新 `frontend-reuse-guide.md`。
- 每个新增功能必须同步增加单元/组件测试，缺陷修复必须增加回归测试；浏览器交互或跨页面流程按风险
  增加 E2E。`pnpm run build` 固定先执行完整 `test:unit`，测试失败不得继续生产构建。
- 旧设备问题确认根因并修复后，必须把可复用故障模式、共享落点和新增门禁归入
  `legacy-device-compatibility.md`，不得只在任务总结或 `project-status.md` 留一次性记录。
- 性能文档只保留最近一次可复现结果，历史测量从 Git 或本地 `.tmp` 查询。
- 直接交付后端的当前契约只放在 `backend/`，已完成的增量计划不长期保留。
- 文档只保留当前规则、事实与待办；功能完成或约束对象消失时，同一任务内清理对应计划、清单、
  索引和历史负向提醒，过程与旧措辞统一从 Git 追溯。
