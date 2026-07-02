# W TODO 备忘

更新时间：2026-07-02

本文档记录暂不适合立即执行、但后续容易遗忘的待办事项。执行具体开发前，应先检查 `docs/project-rules.md`、`docs/project-status.md`、`docs/frontend-reuse-guide.md` 和本文件，确认当前优先级是否仍然成立。

## 待开发事项

| 事项 | 当前状态 | 重新启动条件 | 建议落点 |
| --- | --- | --- | --- |
| MuskSwap 首页 SEO 基础接入 | 已写入计划 `docs/plans/2026-06-30-w-homepage-seo-baseline.md`，暂缓执行 | 网站正式 HTTPS 域名确定后 | `index.html`、`public/robots.txt`、`public/sitemap.xml` |
| 恢复多链网络选择入口 | 全局网络选择配置当前只开放 BSC EVM 与 Solana 入口；Ethereum/Base/XLayer 等 EVM 链配置保留在 EVM 生态运行时内但不进入全局选择配置；非开放 EVM 注入网络在 App 层显示“暂不支持该 EVM 网络”；App pending、EVM 内部切网和 Solana 内部切网已复用 shared `NetworkSelectionDialog` | 对应链的普通兑换 source、native-wrap、余额读取和交易提交流程重新确认可用后 | `src/config/networks.ts`、`src/ecosystems/evm/config/chains.ts`、`src/ecosystems/evm/EvmShell.tsx`、`src/shared/components/NetworkSelectionDialog.tsx` |

## 暂缓事项

| 事项 | 当前状态 | 暂缓原因 | 重新启动条件 | 建议落点 |
| --- | --- | --- | --- | --- |
| 不同链默认交易速度固定档位配置 | 待补充 | 当前默认交易速度功能先使用统一 fallback 档位，后续需要按链补齐最低/标准/快速/即时的真实建议值 | 用户提供各链 gas 档位，或完成链级 gas 策略调研后 | `src/ecosystems/evm/domains/wallet/gas-speed.ts` |

## 处理备注

- V4 / Pancake Infinity 流动性管理已废弃并从代码移除；不要再把相关 adapter、配置、Bin 输入、仓位自动发现或恢复入口作为 TODO，除非有新的明确计划推翻当前决策。
- 网络选择当前通过 `src/config/networks.ts` 暂时只暴露 BSC EVM 和 Solana 入口；恢复其他 EVM 链时先扩展该全局配置，再验收 Header 的“请选择”入口、shared `NetworkSelectionDialog`、EVM `NetworkDialog` wrapper、Solana 切回 BSC/EVM、钱包链同步、token list、余额读取和交易提交流程。
- RouteFi Onchain CA 已完成迁移；普通兑换询价使用 `QuoteEngine` static call，交易提交使用 `SwapExecutor`。本项目只负责前端和 Handler 合约，不规划生产后端部署。
- RouteFi 合约当前不支持原生主币与 wrapped native 直接互转；当前已按 `docs/plans/archive/completed/2026-06-20-w-native-wrap-unwrap.md` 用 `native-wrap` QuoteSource 走标准 WETH9 `deposit()` / `withdraw(uint256)`。
- V3 添加流动性价格区间编辑器已完成轻量区间、市价初始化、初始价格汇率分母显示切换、初始价格缺失时禁用全部范围入口，以及价格可靠时的总金额自动拆分；无可靠价格时隐藏总投入金额模块，主流程不展示 K 线图，后续如做高级图表模式，再复用 `useKlineData`。
- 如果 V3 UI 继续拆成分面板或分步骤表单，应先确定组件边界，再决定 hook 是按协议拆分还是统一管理。
- 默认交易速度固定档位应保持按链配置表结构，不要把链级差异散落在设置弹层或页面组件内。
- OpenFour 内盘已作为独立计划完成，OpenFour 相关本地图标已补入；后续真实样本边界由用户遇到具体案例后再自行补充，不作为当前 TODO。
- Swap 刷新性能计划已完成；后续不要重复实现已完成的 `globalRefreshScheduler`、direct `aggregate3` read plan、`valueMulticall`、RPC 启动测速和 `selection-orchestrator`。
- MuskSwap 首页 SEO 基础接入应等正式域名确认后再执行；执行时只做英文单版本和官网根路径收录，不要新增多语言 SEO、token SEO 或子路由 sitemap。

## 维护规则

- 已恢复执行的事项，应从“暂缓事项”移动到对应计划文档或 `docs/frontend-reuse-guide.md` 的候选项。
- 已完成的事项，应从本文档移除，并在相关 docs 中记录最终复用入口。
- 如果某项 TODO 已不再适用，应直接删除，避免误导后续开发。
