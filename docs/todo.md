# MomoSwap TODO 备忘

更新时间：2026-06-25

本文档记录暂不适合立即执行、但后续容易遗忘的待办事项。执行具体开发前，应先检查 `docs/project-status.md`、`docs/frontend-reuse-guide.md` 和本文件，确认当前优先级是否仍然成立。

## 待开发事项

| 事项 | 当前状态 | 重新启动条件 | 建议落点 |
| --- | --- | --- | --- |
| 恢复 V4 / Pancake Infinity 流动性管理和添加入口 | 已临时隐藏，配置、adapter、自动发现代码保留 | V4/Bin UI 和链上添加/撤出流程重新验收后 | `src/liquidity/config/*`、`src/liquidity/adapters/v4/*`、`LiquidityPage` |
| 恢复多链网络选择入口 | 已临时只展示 BSC，Ethereum/Base/XLayer 等链配置保留但不进入网络选择和自动同步 | 对应链的普通兑换 source、native-wrap、余额读取和交易提交流程重新确认可用后 | `src/config/chains.ts`、`src/layout/AppShell.tsx`、`src/components/NetworkDialog.tsx` |
| Swap 刷新剩余 dirty/prewarm 收敛 | 已完成全局调度器、SwapPage `swap-refresh` quote/price 单任务、关闭“节省 Gas”时的 RouteFi 主动授权预检 dirty 子任务、当前选择余额 dirty 子任务、普通/带 value Multicall3、Handler tax UI、多 RPC 启动测速、gas/fee idle 预热、selection 非常用 token pool kind 与 seed 预询价同 idle 入口预热、Swap 高频当前价 pool kind ready gating、Swap 余额批量刷新、approve 后 allowance 复查、交易后 `post-tx-refresh` one-shot 和授权读取 Multicall3 队列；完整 selection-prewarm 聚合、metadata/内盘主动授权 dirty 触发时机、swap 交易后 allowance/内盘税率补刷仍未完全并入 | 准备继续做性能重构，并能一次性回归 RouteFi、FourMeme、OpenFour、Flap、授权预检和交易后刷新 | `src/pages/swap/SwapPage.tsx`、`src/hooks/useQuotePolling.ts`、`src/hooks/useTokenPricePolling.ts`、`src/rpc/*` |

## 暂缓事项

| 事项 | 当前状态 | 暂缓原因 | 重新启动条件 | 建议落点 |
| --- | --- | --- | --- | --- |
| V4/Bin 流动性 UI 大改后的 range/Bin 输入抽取 | 暂缓 | V3 添加流动性价格区间编辑器第一阶段已落地；V4/Bin 和剩余管理 UI 结构尚未完成大改，过早抽取 `useLiquidityRangeInputs` 容易固化旧交互 | V4/Bin UI 方案确认，并完成主要页面结构调整后 | `src/liquidity/use-liquidity-range-inputs.ts` |
| 不同链默认交易速度固定档位配置 | 待补充 | 当前默认交易速度功能先使用统一 fallback 档位，后续需要按链补齐最低/标准/快速/即时的真实建议值 | 用户提供各链 gas 档位，或完成链级 gas 策略调研后 | `src/wallet/gas-speed.ts` |
| V4 撤出流动性预计获得数量估算 | 待补充 | 当前 V4 CL/Bin adapter 尚未返回可撤出的 token0/token1 数量，UI 先显示预计获得框并用 `--` 占位 | 确认 V4 CL/Bin 仓位数量估算公式和所需链上字段后 | `src/liquidity/adapters/v4/*` |

## 处理备注

- 暂缓期间不要优先抽取 `useLiquidityRangeInputs`，除非 V4/Bin UI 大改已经进入实现阶段。
- V4 / Pancake Infinity 的 DEX 配置当前通过 `enabled=false` 暂时隐藏；恢复时优先检查配置 enabled、费率选项、添加/管理表单和 adapter 交易构造。
- 网络选择当前通过 `getSelectableChains()` 暂时只暴露 BSC；恢复其他链时先扩展 `SELECTABLE_CHAIN_IDS`，再验收 Header、NetworkDialog、钱包链同步、token list、余额读取和交易提交流程。
- RouteFi Onchain CA 已完成迁移；普通兑换询价使用 `QuoteEngine` static call，交易提交使用 `SwapExecutor`，后端只保留后台扫块、测试池子、自动注册合格 V4 池等职责。
- RouteFi 合约当前不支持原生主币与 wrapped native 直接互转；当前已按 `docs/plans/2026-06-20-momoswap-native-wrap-unwrap.md` 用 `native-wrap` QuoteSource 走标准 WETH9 `deposit()` / `withdraw(uint256)`。
- V3 添加流动性价格区间编辑器已完成轻量区间、市价初始化、初始价格汇率分母显示切换、初始价格缺失时禁用全部范围入口，以及价格可靠时的总金额自动拆分；无可靠价格时隐藏总投入金额模块，主流程不展示 K 线图，后续如做高级图表模式，再复用 `useKlineData`。
- 如果 V3/V4 UI 大改后仍保留 tick、价格区间、Bin 数量、active id、Bin ids 等输入状态，再统一抽成 hook。
- 如果 V3/V4 UI 改成分面板或分步骤表单，应先确定组件边界，再决定 hook 是按协议拆分还是统一管理。
- 默认交易速度固定档位应保持按链配置表结构，不要把链级差异散落在设置弹层或页面组件内。
- V4 预计获得框在数量估算补齐前只能作为位置提示，不要在提交交易时依赖 `--` 占位值。
- OpenFour 内盘已作为独立计划完成，OpenFour 相关本地图标已补入；后续仅按真实样本补充边界状态。
- Swap 刷新性能计划已部分执行；后续继续时优先从 `docs/plans/2026-06-25-momoswap-swap-refresh-performance.md` 的未执行项开始，不要重复实现已完成的 `globalRefreshScheduler`、`queueReadMulticall`、`valueMulticall` 和 RPC 启动测速。

## 维护规则

- 已恢复执行的事项，应从“暂缓事项”移动到对应计划文档或 `docs/frontend-reuse-guide.md` 的候选项。
- 已完成的事项，应从本文档移除，并在相关 docs 中记录最终复用入口。
- 如果某项 TODO 已不再适用，应直接删除，避免误导后续开发。
