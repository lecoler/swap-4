# MomoSwap TODO 备忘

更新时间：2026-06-20

本文档记录暂不适合立即执行、但后续容易遗忘的待办事项。执行具体开发前，应先检查 `docs/project-status.md`、`docs/frontend-reuse-guide.md` 和本文件，确认当前优先级是否仍然成立。

## 待开发事项

| 事项 | 当前状态 | 开发计划 | 启动前置条件 | 建议落点 |
| --- | --- | --- | --- | --- |
| OpenFour 内盘接入 | 待开发 | `docs/plans/2026-06-16-momoswap-openfour-internal-swap.md` | 开发时按计划分模块提交 | `src/quotes/internal`、`src/pages/swap/SwapPage.tsx`、`src/quotes/internal/internal-trade-plan.ts` |
| V4 仓位自动发现 | 待开发 | `docs/plans/2026-06-18-momoswap-v4-position-auto-discovery.md` | 开发时按计划分模块提交 | `src/liquidity/adapters/v4/*`、`src/liquidity/use-liquidity-position-lookup.ts` |
| Native/Wrapped Native wrap/unwrap | 待开发 | `docs/plans/2026-06-20-momoswap-native-wrap-unwrap.md` | 开发前先提交当前未提交变更；实现时按链级 `wrappedNative` 配置，不写死 BNB/WBNB | `src/config/chains.ts`、`src/tokens/wrapped-native.ts`、`src/quotes/native-wrap/*`、`src/pages/swap/SwapPage.tsx` |
| RouteFi 高级路线详情 | 待开发 | `docs/plans/2026-06-20-momoswap-routefi-advanced-route-details.md` | 需要在交易明细展示具体 venue、FSTSwap、池地址、V4 `poolId`、fee 或 hooks 时启动；实现前先参考 `docs/routefi-protocol-pool-display.md` | `src/routefi/onchain/*`、`src/components/QuoteDetails.tsx`、`src/pages/swap/SwapPage.tsx` |

## 暂缓事项

| 事项 | 当前状态 | 暂缓原因 | 重新启动条件 | 建议落点 |
| --- | --- | --- | --- | --- |
| V4/Bin 流动性 UI 大改后的 range/Bin 输入抽取 | 暂缓 | V3 添加流动性价格区间编辑器第一阶段已落地；V4/Bin 和剩余管理 UI 结构尚未完成大改，过早抽取 `useLiquidityRangeInputs` 容易固化旧交互 | V4/Bin UI 方案确认，并完成主要页面结构调整后 | `src/liquidity/use-liquidity-range-inputs.ts` |
| 不同链默认交易速度固定档位配置 | 待补充 | 当前默认交易速度功能先使用统一 fallback 档位，后续需要按链补齐最低/标准/快速/即时的真实建议值 | 用户提供各链 gas 档位，或完成链级 gas 策略调研后 | `src/wallet/gas-speed.ts` |
| V4 撤出流动性预计获得数量估算 | 待补充 | 当前 V4 CL/Bin adapter 尚未返回可撤出的 token0/token1 数量，UI 先显示预计获得框并用 `--` 占位 | 确认 V4 CL/Bin 仓位数量估算公式和所需链上字段后 | `src/liquidity/adapters/v4/*` |

## 处理备注

- 暂缓期间不要优先抽取 `useLiquidityRangeInputs`，除非 V4/Bin UI 大改已经进入实现阶段。
- RouteFi Onchain CA 已完成迁移；普通兑换询价使用 `QuoteEngine` static call，交易提交使用 `SwapExecutor`，后端只保留后台扫块、测试池子、自动注册合格 V4 池等职责。
- RouteFi 合约当前不支持原生主币与 wrapped native 直接互转；后续按 `docs/plans/2026-06-20-momoswap-native-wrap-unwrap.md` 用 `native-wrap` QuoteSource 走标准 WETH9 `deposit()` / `withdraw(uint256)`。
- RouteFi 高级路线详情已新增待开发计划，后续按 `docs/plans/2026-06-20-momoswap-routefi-advanced-route-details.md` 实现；主界面仍只在兑换路径箭头显示 DEX 图标，详情弹层按 `docs/routefi-protocol-pool-display.md` 使用 `venueKey` 细分 V2-like，并对 Infinity / UniV4 decode `adapterData` 读取 `poolId`。
- V3 添加流动性价格区间编辑器已完成轻量区间、市价初始化、初始价格汇率分母显示切换、初始价格缺失时禁用全部范围入口，以及价格可靠时的总金额自动拆分；无可靠价格时隐藏总投入金额模块，主流程不展示 K 线图，后续如做高级图表模式，再复用 `useKlineData`。
- 如果 V3/V4 UI 大改后仍保留 tick、价格区间、Bin 数量、active id、Bin ids 等输入状态，再统一抽成 hook。
- 如果 V3/V4 UI 改成分面板或分步骤表单，应先确定组件边界，再决定 hook 是按协议拆分还是统一管理。
- 默认交易速度固定档位应保持按链配置表结构，不要把链级差异散落在设置弹层或页面组件内。
- V4 预计获得框在数量估算补齐前只能作为位置提示，不要在提交交易时依赖 `--` 占位值。
- V4 仓位自动发现执行时，Pancake Infinity Bin 按计划直接使用 Pancake explorer API；Pancake/Uniswap V4 CL 按计划使用 `nextTokenId + ownerOf` 扫描器，完成后再清理“手动输入 Bin tokenIds”相关过时文案。
- OpenFour 内盘接入应作为独立计划执行，不要混入 Four/Flap 既有计划；实现完成后从“待开发事项”移除，并更新 `docs/project-status.md`、`docs/plans/README.md` 和 `docs/performance-budget.md`。

## 维护规则

- 已恢复执行的事项，应从“暂缓事项”移动到对应计划文档或 `docs/frontend-reuse-guide.md` 的候选项。
- 已完成的事项，应从本文档移除，并在相关 docs 中记录最终复用入口。
- 如果某项 TODO 已不再适用，应直接删除，避免误导后续开发。
