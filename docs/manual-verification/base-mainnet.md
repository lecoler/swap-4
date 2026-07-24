# Base Mainnet 人工验收清单

更新时间：2026-07-23

本清单只记录 Base 主网接入仍需人工确认的运行时行为。任何授权、Swap 或 Liquidity 写入都必须在执行前再次向用户展示完整目标地址、代币、数量和最大费用，并取得明确确认。

## 已完成的只读门禁

- [x] 所有合约和代币常量通过 EIP-55 校验；V2 Router02 使用 `0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24`，V3 PositionManager 使用 `0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1`。
- [x] PublicNode 与 Base 官方 RPC 返回 chainId 8453，QuoteEngine、SwapExecutor、WETH、USDC、EURC、Uniswap V2/V3 和 Multicall3 runtime code/hash 一致且非空。
- [x] QuoteEngine Exact Input 与 Exact Output 可解码并可重复：0.001 ETH 的 Exact Input 样本返回约 1.929 USDC；1 USDC Exact Output 样本返回约 0.00051852 ETH 输入；routeHash 可由 `hashRoute` 复核。
- [x] 实测 Route 为 `id("UNISWAP_V3")`、fee 100；未知 venue 的单元测试继续使用中性协议族标签。
- [x] SwapExecutor 只读 `eth_call` 模拟成功，样本返回 1,929,382 USDC 最小单位；`eth_estimateGas` 为 541,050。未签名、未广播、未发送交易。
- [x] PublicNode、Base 官方 RPC 与 QuickNode 均通过 chainId 校验并支持 Batch。
- [x] Base internal-anchor Handler `0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155` 的部署 receipt、creation/runtime 指纹、immutable owner 和非代理槽通过只读验收；充值交易 `0xea086c521f127689a5394cdc516816c407e0e745470b6a6787a193cbcc8d48c6` 已转入固定 `0.0001 ETH` 样本。
- [x] 已部署 Handler 的 WETH 独立寻路、V2/V3 `POOL_SPOT`、其他协议 `QUOTE_ESTIMATE`、Oracle/Sequencer、USDC direct-reverse 三阶段测税和 owner/非 owner 提款权限通过只读验收；真实预充值余额测税前后均为 `0.0001 ETH`。
- [x] 前端以独立版本化配置接入 Base Handler；Base 跳过 `detectTokenPoolTypes`、legacy price 与 independent-route tax，失败沿用候补且不阻断 RouteFi。
- [x] `RUSSELL 0x0C5142BC58f9A61AB8C3D2085DD2F4e550c5cE0B` 与 `TRUMP 0x2e1d332893Dc16124194E598a29866D2d5e8786b` 通过真实只读 buy Route、V2/V3 直接反转和已部署 Handler 三阶段测税；官方 RPC 限流后再次只读复核通过，未广播交易。

以上报价和 Gas 数据是 2026-07-22 的链上快照，不作为价格或费用承诺。

## 页面与 RPC

- [ ] 部署包含本次配置的前端后，从真实 `https://app.muskswap.club` 页面确认 QuickNode CORS 请求成功、Footer 显示短 ID 且不泄漏完整 URL。
- [ ] 在开发环境确认 QuickNode 不可用时自动回退 PublicNode/Base 官方 RPC，Swap、余额、token metadata 和 Footer 仍可用。
- [ ] 桌面和 390×844 移动端确认网络列表为 BSC/Base/Solana，Base 默认币对 ETH/USDC，常用代币含 ETH/WETH/USDC/EURC。
- [ ] 刷新、从 BSC/Base/Solana 来回切换后确认链、币对、Gas、Route/Quote 和 Liquidity 状态不串链。

## 钱包与 Gas

- [ ] 已授权钱包位于 Base 时自动采用 Base；手动选择 Base 时验证 `wallet_switchEthereumChain`，钱包缺链时验证 `wallet_addEthereumChain` 参数。
- [ ] 设置页仅显示默认、标准 0.01、快速 0.1、即时 0.5 gwei；历史 `lowest` 缓存回退默认。
- [ ] 默认档读取钱包 `eth_gasPrice`；读取失败时不传 fee 字段。固定档低于当前 base fee 时显示“Gas 价格低于网络要求”的可操作提示。

## Swap（需要再次确认后才能写入）

- [ ] 再次核对 QuoteEngine：`0xad063692b5BfcB2482008af0736Fc3479622E5c8`。
- [ ] 再次核对 SwapExecutor/ApprovalSpender：`0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3`。
- [ ] 小额 ETH→USDC Exact Input、USDC→ETH Exact Input，以及合约实际支持方向的 Exact Output；确认 routeHash、最小接收/最大支付、recipient、deadline、Gas 与浏览器链接。
- [ ] ERC-20 allowance 不足时只授权给当前链 SwapExecutor；验证普通 approve+swap 与支持钱包的 EIP-5792 batch，不允许跨链复用 spender。
- [ ] 覆盖 V2-like、V3-like、Infinity、Custom Router、Uniswap V4、Native Bridge 与未知 venue；Liquidity 的 DEX 列表不得过滤 Swap route。
- [ ] 在桌面与移动端使用真实 Base V2/V3 Route 确认固定路线报价成功后当前价立即刷新，价格轮询周期为 6666ms；unsupported/quality rejected 时 UI 使用候补且 RouteFi 仍可提交。

## Liquidity（需要再次确认后才能写入）

- [ ] 只显示 Uniswap V2/V3；V3 费率顺序 0.3%/0.05%/0.01%/1%，默认 0.3%。
- [ ] V2 pair 查询、添加、移除、LP allowance 的目标均为官方 Base Factory/Router02；原生 ETH 正确规范化为 WETH。
- [ ] V3 pool/position 查询、mint、increase、decrease、collect、burn 与 ERC-20 allowance 的目标均为官方 Base Factory/PositionManager；full-range tick 对齐当前 fee tier spacing。
- [ ] 从 BSC 切到 Base 后 DEX、fee、token、pool、position 和 pending action 全部重置到 Base 上下文。

## 发布门禁

- [ ] `pnpm run check:full` 全部通过。
- [ ] 生产构建的首屏 runtime 检查确认 Base RPC、RouteFi 合约和 Base 常用代币地址未进入 App/entry 初始 chunk。
- [ ] 完成真实钱包验收后，仅记录结论；不得提交账户、签名、私钥、助记词或临时交易 payload。
