# 人工验收入口

更新时间：2026-07-21

本目录只保留自动化测试或 Codex 无法安全完成、必须依赖真实钱包、真实 App、真实链上交易或链级样本的验收事项。它不是开发 TODO 或历史计划归档。

## 当前待人工验收

| 事项 | 当前阻塞 | 验收入口 |
| --- | --- | --- |
| BSC 主网真实交易 | 自动化与只读链上检查不能代替用户签名、授权和广播 | [`bsc-mainnet-transactions.md`](bsc-mainnet-transactions.md) |
| Solana 多钱包兼容 | 需要分别安装真实钱包并验证其注入、连接和签名返回形态 | [`solana-wallet-provider-compatibility.md`](solana-wallet-provider-compatibility.md) |
| Ethereum、Base、XLayer 入口恢复 | 对应链的报价、余额、wrap 和提交能力尚未逐链验收 | [`evm-network-reenable.md`](evm-network-reenable.md) |
| EVM 分链 Gas 速度档位 | 缺少不同链和不同时段的真实建议值样本 | [`evm-gas-speed-presets.md`](evm-gas-speed-presets.md) |

## 已完成并清理

- Binance App Web3 / DApp Browser 清单已由用户在 2026-07-21 确认完成人工验证；原临时 checklist 已删除，稳定结论已写入 [`../project-status.md`](../project-status.md) 和 [`../completed-work.md`](../completed-work.md)。

## 维护规则

- 只有无法由代码、单元测试、E2E、构建门禁或只读 RPC 完成的项目才能进入本目录。
- 每个文件必须写明前置条件、操作步骤、验收标准和结果记录位置，不保存私钥、助记词、RPC 密钥或钱包导出数据。
- 验收完成后删除对应文件，把稳定结论合并到 `project-status.md`、`completed-work.md` 或相关专项文档；历史步骤由 Git 保留。
- 需要先开发才能验证的功能仍应先形成明确实现任务，本目录只承接最后的人工验收部分。
