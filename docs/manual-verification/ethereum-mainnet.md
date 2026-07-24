# Ethereum Mainnet 人工验收

状态：Handler 部署、精确 `0.0001 ETH` 充值、funded 三阶段测税、生产 Registry 激活、自动化、当前生产 Origin RPC CORS 与本地 Chrome 只读验收均已完成；Uniswap V3 mint/add liquidity 已由用户完成并通过链上验证，其余主网写入仍需逐笔授权。

## 部署后只读验收

- [x] 用户提供完整 EIP-55 Handler 地址和部署交易哈希。
- [x] receipt success，交易为直接 contract creation，发送方为 `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
- [x] creation input、runtime 长度和 hash 与 `ca/ethereum/README.md` 指纹一致。
- [x] `owner()` 等于部署钱包。
- [x] EIP-1967 implementation、admin、beacon 槽均为零。
- [x] Chainlink ETH/USD runtime、decimals、round metadata、3600 秒陈旧门禁通过。
- [x] L1 分支不读取 Sequencer Uptime Feed。
- [x] internal-anchor Handler `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042` 的调用方 QuoteEngine、WETH 独立寻路、V2/V3 `POOL_SPOT`、其他协议 `QUOTE_ESTIMATE` 与 state override 测税只读向量通过。
- [x] 用户通过交易 `0x444e76ee5501a660a84883b60e43f666ada3d05ff2dc639aa77341f14522e797` 充值固定 `0.0001 ETH`；funded 门禁确认余额精确匹配且三阶段测税前后不变。

## 前端启用后只读验收

- [x] Ethereum 出现在网络选择中，BSC 仍为无历史偏好时的默认 EVM 网络。
- [x] 默认币对为 ETH → USDC，WETH、USDC、USDT、DAI 图标、地址与精度正确。
- [x] 区块周期 `12_000ms` 派生刷新周期 `40_000ms`、展示 freshness `80_000ms`。
- [x] RouteFi、Handler、V2/V3 Liquidity、Gas 与缓存均按 Chain ID `1` 隔离。
- [x] 当前 QuoteEngine 为 `0xdC7c03c7B00441564b47C59e1d2381e7f3E9B417`，SwapExecutor/ApprovalSpender 为 `0xA0307F12D66F114465fFAE0De33041E22587812B`；两者 checksum、runtime 与 EIP-1967 非代理槽已完成只读核验。
- [x] 合约切换后的 `pnpm run validate:handler:ethereum` 已通过 internal-anchor 价格、已充值 Handler 三阶段测税和安全向量，live tax 为 `statusBits=7`、`failedStage=0`；全程未签名或广播交易。
- [x] 默认 Gas 使用 `eth_gasPrice`；设置弹层展示 0.2/0.5/0.75 gwei 固定档，低于最新 base fee 的拦截由自动化测试覆盖。
- [x] QuickNode 白名单和四个生产 RPC 已在当前生产 Origin `https://app.muskswap.club` 下通过 OPTIONS/POST CORS，POST 均返回 Chain ID `1`；新增其他生产域名时需按新 Origin 重新复核。
- [x] BSC、Base、Solana 默认值、交易路径、首屏资源和 Bundle 无回退。

## 用户明确授权后才可执行的写入

- [ ] ETH/WETH/USDC/USDT/DAI RouteFi Exact Input/Output。
- [ ] Ethereum USDT 非零不足 allowance：`approve(0)` → `approve(0xA0307F12D66F114465fFAE0De33041E22587812B)` → Swap。
- [ ] EIP-5792：reset、target、swap 顺序保持原子批量。
- [x] Uniswap V3 mint/add liquidity：交易 [`0xbcfd7ffaad23a22d94a538ad8c87cbcd498d2d414b5027ebfe2e58c3b6b1cee1`](https://etherscan.io/tx/0xbcfd7ffaad23a22d94a538ad8c87cbcd498d2d414b5027ebfe2e58c3b6b1cee1) 成功调用官方 PositionManager `0xC36442b4a4522E871399CD717aBDD847Ab11FE88` 的 `mint`，为 WETH/USDT 0.05% 池铸造 NFT `1339236`；实际加入 `0.000012158117461996 ETH/WETH + 0.036327 USDT`。
- [ ] Uniswap V2 add/remove。
- [ ] Uniswap V3 increase/decrease/collect/burn。
- [ ] 用户拒绝第二笔授权、固定 Gas 不可用、余额不足、RPC fallback 与确定性 revert。
