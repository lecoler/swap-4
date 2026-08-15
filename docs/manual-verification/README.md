# 人工验收入口

更新时间：2026-08-15

## 当前状态

Robinhood 主网接入的仓库实现已经完成，前端、真实 V4 及 Handler funded 只读验收已通过；
当前仍有不属于代码实施的真实 Swap、Liquidity 和生产发布证据等待用户配合，见
[`robinhood-mainnet.md`](robinhood-mainnet.md)。

BSC 账户动态自动滑点与四内盘聚合的生产构建、钱包、授权后重验、真实小额交易和发布验收已由
用户于 2026-08-15 确认完成，对应人工清单已删除。稳定结论已归入
[`../project-status.md`](../project-status.md)、[`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
和 [`../references/bsc-internal-market-aggregator/README.md`](../references/bsc-internal-market-aggregator/README.md)；
仓库不长期保存账户、签名或临时交易载荷。

用户已确认此前文档中 Base、Ethereum、Arbitrum One、PGP、X Layer 以及
BSC V2 子母代币路由相关的页面、钱包、Gas、Swap、授权、流动性、异常恢复、
RPC 回退和跨链状态隔离清单均已完成，结果无误。稳定结论已汇总到
[`../project-status.md`](../project-status.md) 和对应专项规范；逐项操作记录、
账户信息、签名和临时交易载荷不在仓库中长期保存。

此前已完成的 BSC、Binance App Web3 / DApp Browser 和 Solana 钱包兼容验收
结论继续有效。

## 维护规则

- 只有无法由代码、单元测试、E2E、构建门禁或只读 RPC 完成的项目才能进入
  本目录。
- 每份新清单必须写明前置条件、操作步骤、验收标准和结果记录位置，不得保存
  私钥、助记词、RPC 密钥、签名或钱包导出数据。
- 验收完成后删除对应清单，把稳定结论合并到 `project-status.md` 或相关专项
  规范；历史步骤由 Git 保留。
- 需要先开发才能验证的功能应先形成明确实现任务，本目录只承接最后的人工
  验收部分。
