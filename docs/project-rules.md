# W Project Rules

更新时间：2026-07-15

本文档记录 W 项目的长期边界规则。后续新增计划、代码或文档前，应先检查本文档，避免恢复已废弃方向或重新引入旧命名。

## 固定规则

- `W` 是本项目固定的内部命名空间。当前网站标题、favicon、Header Logo 和对外展示名称为 `MuskSwap`；代码命名空间、localStorage key、项目文档、测试样例和内部文案默认继续使用 `W` / `w`，不回退到 `momo` / `momoswap`，也不为旧命名保留兼容迁移。
- 项目范围是静态前端加 `contracts/Handler.sol` 合约；不要规划生产后端部署或前端依赖的后端报价/签名服务。
- 普通 Swap 的最优报价交由 RouteFi / Handler 合约能力处理；前端不做多源最优报价竞价。
- RouteFi 用户交易只允许先询价再按固定 Route 提交；`QuoteEngine.quoteBest*` 仅用于路线发现，前端和 Handler 均不得恢复 `SwapExecutor` 的链上重选路线提交入口。
- BSC RouteFi 的 base token 必须直接复用 `src/ecosystems/evm/domains/tokens/common-tokens.ts` 当前常用代币集合，当前为 `BNB / WBNB / ETH / USDT / USDC / USD1 / FIST`；不得在 RouteFi config、feeMode、UI 或文档中维护第二份地址/符号列表。后续调整常用代币时，选币约束、feeMode 和 RouteFi base 判断必须自动同步。
- RouteFi 的 0.8% UI-only 预估偏移只用于至少一侧为非常用代币的兑换；两侧均为 common token 时必须展示链上原始预估值。该判断同样复用 `common-tokens.ts`，不得维护第二份豁免列表。
- BSC Swap 用户主动选币后必须至少保留一侧常用代币；若新选择导致两侧均为非常用代币，保留用户刚选中的代币，并把另一侧重置为默认主币 BNB。历史非法缓存回退默认 `BNB -> USDT`；内盘识别后的实际募集币校正不受该 RouteFi 选币约束覆盖。
- EVM Swap 有有效金额时，`approveReady`、`approvalPending`、`readyToSwap` 都必须继续周期刷新 quote 与 Handler 当前价；只有 `finalLoading`、`approving`、`batchSubmitting`、`swapSubmitting` 等正在构造或发送交易的状态可以暂停 quote。Handler 当前价不得因 quote 门禁被连带永久暂停。
- RouteFi Handler 模拟测税必须把买入 Route 的完整池序列按逆序逐腿反转后作为卖出 Route；当前支持 1–4 条连续、每 leg 单池的 V2-like / V3-like 路由，不得恢复单 leg 限制，也不得回退独立卖出 `quoteBest`。无法安全反转时显示 `unavailable`，不能解释为 0 税。
- EVM Swap 自动滑点必须区分持久化偏好与当前运行态：当前方向测税明确为 `unavailable` 时，保留自动偏好但临时使用已保存的手动滑点，交易明细不得显示“（自动）”；税率恢复后自动恢复 `当前方向税率 + 1%`。暂停和恢复都不得改写自动偏好或手动滑点缓存；`status='failed'` 但 `buyTaxBps !== null` 仍视为可用。
- 流动性管理只保留 V2 / V3。V4 / Pancake Infinity 流动性管理已废弃，后续不要新增或恢复相关 adapter、配置、UI、测试和 TODO，除非有新的明确计划推翻该决策。

## 维护要求

- 修改品牌、项目边界、报价职责或流动性范围前，必须先更新本文档，再同步 `docs/project-status.md`、`docs/frontend-reuse-guide.md` 和相关专项文档。
- 发现旧计划或 TODO 与本文档冲突时，优先清理或标记废弃，避免后续误执行。
