# 人工验收入口

更新时间：2026-08-03

本目录只保留自动化测试或 Codex 无法安全完成、必须依赖真实钱包、真实 App、真实链上交易或链级样本的验收事项。它不是开发 TODO 或历史计划归档。

## 当前待人工验收

- [`base-mainnet.md`](base-mainnet.md)：Base 生产 Origin/CORS、真实钱包切链、Gas、Swap 授权/交易与 Uniswap V2/V3 Liquidity 小额主网验收。只读合约与 RPC 门禁已完成，任何写入仍需用户再次确认。
- [`ethereum-mainnet.md`](ethereum-mainnet.md)：Ethereum Handler 部署、当前生产 Origin/CORS 与 Registry 启用均已完成；仅保留用户逐笔授权后的主网写入验收。
- [`arbitrum-one-mainnet.md`](arbitrum-one-mainnet.md)：Arbitrum Handler 部署、充值、funded 门禁、生产 Profile/RPC 和自动化已完成；仅保留用户逐笔授权后的主网写入验收。
- [`pgp-chain-mainnet.md`](pgp-chain-mainnet.md)：PGP Handler 部署、精确 `10 PGA` 充值、funded 门禁、生产 Profile/RPC、自动化与主要只读 Chrome 验收已完成；保留 TokenPocket 连接态报价复核和用户逐笔授权后的 Swap、wrap/unwrap、Approve、EIP-5792 与 PGPSwap V2 主网写入。
- [`x-layer-mainnet.md`](x-layer-mainnet.md)：X Layer Handler 部署、精确
  `0.001 OKB` 充值、双 RPC funded 门禁、生产入口、自动化、首屏矩阵与
  Chrome 验收已完成；仅保留用户逐笔授权后的 Swap、wrap/unwrap、
  Approve、EIP-5792 与五个 V2 主网写入。
- [`fourmeme-flap-native-buy.md`](fourmeme-flap-native-buy.md)：FourMeme / Flap
  非原生募集币内盘的 BNB Exact Input 一键买入已完成代码、只读模拟和浏览器门禁验证；
  仅保留用户逐笔确认后的两个协议小额主网广播验收。

## 已完成并清理

- BSC 主网真实交易闭环已由用户在 2026-07-22 确认完成人工验证；原临时验收清单已删除，稳定结论已写入 [`../project-status.md`](../project-status.md) 和 [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)。
- Binance App Web3 / DApp Browser 清单已由用户在 2026-07-21 确认完成人工验证；原临时 checklist 已删除，稳定结论已写入 [`../project-status.md`](../project-status.md)。
- Solana 钱包兼容清单已由用户在 2026-07-21 确认完成人工验证；原临时 checklist 已删除，稳定结论已写入 [`../project-status.md`](../project-status.md) 和 [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)。
- Ethereum 已按 2026-07-24 的接入计划完成 Handler、前端和只读门禁。

## 维护规则

- 只有无法由代码、单元测试、E2E、构建门禁或只读 RPC 完成的项目才能进入本目录。
- 每个文件必须写明前置条件、操作步骤、验收标准和结果记录位置，不保存私钥、助记词、RPC 密钥或钱包导出数据。
- 验收完成后删除对应文件，把稳定结论合并到 `project-status.md` 或相关专项文档；历史步骤由 Git 保留。
- 需要先开发才能验证的功能仍应先形成明确实现任务，本目录只承接最后的人工验收部分。
