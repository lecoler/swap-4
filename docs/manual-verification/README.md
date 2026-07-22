# 人工验收入口

更新时间：2026-07-22

本目录只保留自动化测试或 Codex 无法安全完成、必须依赖真实钱包、真实 App、真实链上交易或链级样本的验收事项。它不是开发 TODO 或历史计划归档。

## 当前待人工验收

当前没有待人工验收事项。

## 已完成并清理

- BSC 主网真实交易闭环已由用户在 2026-07-22 确认完成人工验证；原临时验收清单已删除，稳定结论已写入 [`../project-status.md`](../project-status.md) 和 [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)。
- Binance App Web3 / DApp Browser 清单已由用户在 2026-07-21 确认完成人工验证；原临时 checklist 已删除，稳定结论已写入 [`../project-status.md`](../project-status.md)。
- Solana 钱包兼容清单已由用户在 2026-07-21 确认完成人工验证；原临时 checklist 已删除，稳定结论已写入 [`../project-status.md`](../project-status.md) 和 [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)。
- Ethereum、Base、XLayer 配置已按产品范围删除，不再保留入口恢复验收；相应的分链 Gas 档位采样也已取消。

## 维护规则

- 只有无法由代码、单元测试、E2E、构建门禁或只读 RPC 完成的项目才能进入本目录。
- 每个文件必须写明前置条件、操作步骤、验收标准和结果记录位置，不保存私钥、助记词、RPC 密钥或钱包导出数据。
- 验收完成后删除对应文件，把稳定结论合并到 `project-status.md` 或相关专项文档；历史步骤由 Git 保留。
- 需要先开发才能验证的功能仍应先形成明确实现任务，本目录只承接最后的人工验收部分。
