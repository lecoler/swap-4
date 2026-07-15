# W TODO 备忘

更新时间：2026-07-15

本文档记录暂不适合立即执行、但后续容易遗忘的待办事项。执行具体开发前，应先检查 `docs/project-rules.md`、`docs/project-status.md`、`docs/frontend-reuse-guide.md` 和本文件，确认当前优先级是否仍然成立。

## 待开发事项

| 事项 | 当前状态 | 重新启动条件 | 建议落点 |
| --- | --- | --- | --- |
| 恢复多链网络选择入口 | 全局网络选择配置当前只开放 BSC EVM 与 Solana 入口；Ethereum/Base/XLayer 等 EVM 链配置保留在 EVM 生态运行时内但不进入全局选择配置；检测到这些 EVM 注入网络时应用仍默认进入 BSC，钱包已连接时由 Header 显示“网络不一致”；App pending、EVM 内部切网和 Solana 内部切网已复用 shared `NetworkSelectionDialog` | 对应链的普通兑换 source、native-wrap、余额读取和交易提交流程重新确认可用后 | `src/config/networks.ts`、`src/ecosystems/evm/config/chains.ts`、`src/ecosystems/evm/EvmShell.tsx`、`src/shared/components/NetworkSelectionDialog.tsx` |

## 暂缓事项

| 事项 | 当前状态 | 暂缓原因 | 重新启动条件 | 建议落点 |
| --- | --- | --- | --- | --- |
| 不同链默认交易速度固定档位配置 | 待补充 | 当前默认交易速度功能先使用统一 fallback 档位，后续需要按链补齐最低/标准/快速/即时的真实建议值 | 用户提供各链 gas 档位，或完成链级 gas 策略调研后 | `src/ecosystems/evm/domains/wallet/gas-speed.ts` |

## 维护规则

- 本文档只保留未完成候选；已实现结论、禁止恢复的方向和架构规则分别进入 `project-status.md`、`completed-work.md` 与 `project-rules.md`，不得在 TODO 重复维护。
- 已恢复执行的事项，应从本文档移入 `docs/plans/` 的进行中计划；完成后更新 `project-status.md` 与 `completed-work.md`。
- 已完成的事项，应从本文档移除，并在相关 docs 中记录最终复用入口。
- 如果某项 TODO 已不再适用，应直接删除，避免误导后续开发。
