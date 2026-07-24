# Arbitrum One 主网人工验收

状态：Handler 部署、精确 `0.0001 ETH` 充值、funded 三阶段测税、生产 Registry、RPC CORS、单元测试与生产构建均已完成；真实钱包写入仍需用户逐笔授权。

## 已完成的只读验收

- [x] Handler `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` 的部署 receipt、creation/runtime、immutable owner 和 EIP-1967 非代理槽通过双 RPC 核验。
- [x] 部署钱包与 owner 均为 `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
- [x] 充值交易 `0x29f2ff0d22a2d098b4da4504de9c39044eaa9e380064674a9704a684e5bf80a3` 成功；目标为 Handler、value 精确为 `0.0001 ETH`、calldata 为空。
- [x] 真实余额 funded 三阶段测税返回 `statusBits=7`、`failedStage=0`，调用前后余额不变。
- [x] ETH/WETH 返回 `ORACLE`；USDC、USD₮0、DAI 返回 `POOL_SPOT`；调用方 QuoteEngine 与 internal-anchor ABI 生效。
- [x] NodeReal、PublicNode 与 Arbitrum 官方 HTTP RPC 曾通过 Chain ID、POST 与生产 Origin CORS，dRPC 与 PublicNode WSS 也完成过只读核验；当前生产清单只保留 NodeReal HTTP、Arbitrum 官方 HTTP 与 dRPC WSS，PublicNode HTTP/WSS 已于 2026-07-24 移除。
- [x] Arbitrum 出现在网络选择，默认币对、资产图标、Arbiscan、Gas、RouteFi、Handler、V2/V3 Liquidity 和缓存均按 Chain ID `42161` 隔离。
- [x] 默认 Gas 使用 `eth_gasPrice`；固定档为 0.03/0.1/0.5 gwei，低于最新可执行最低值时禁止提交。
- [x] `expectedBlockTimeMs=250` 派生 `833ms` 活跃刷新和 `1,666ms` freshness；默认 Gas 与 Handler 当前价共用刷新 tick。
- [x] `eth_estimateGas` 与 NodeInterface `gasEstimateComponents` 对照确认 L1 calldata component 已包含在总估算中。
- [x] BSC、Base、Ethereum、Solana 的默认值、链级缓存、首屏资源与功能列表自动化回归通过。

## 用户明确授权后才可执行的写入

- [ ] ETH/WETH/USDC/USD₮0/DAI RouteFi Exact Input/Exact Output。
- [ ] ERC-20 approve spender 为 `0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36`，确认授权金额后再发送。
- [ ] 原生 ETH 与 ERC-20 的普通发送、余额不足和 Native MAX。
- [ ] Uniswap V2 add/remove liquidity。
- [ ] Uniswap V3 mint/increase/decrease/collect/burn，fee 覆盖 0.3%/0.05%/0.01%/1%。
- [ ] 固定 Gas 低于最新网络最低值、RPC fallback、确定性 revert、钱包拒签与链中途切换。

所有写入均需在钱包确认页再次核对 Chain ID `42161`、目标地址、金额和 calldata；本清单不授权 Codex 自动签名或广播交易。
