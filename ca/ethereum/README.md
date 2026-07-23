# Ethereum Mainnet Handler

本目录是 Ethereum Mainnet（Chain ID `1`）的 RouteFi route-aware Handler 部署候选。它由 Base Handler 按链级常量最小改造而来，保留固定 V2/V3 Route 价格、严格反向 Route 测税、owner 提款与 RouteFi 合约运行时代码检查。

当前状态：Handler 已部署至 `0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155`，部署交易为 `0x4a630875d0f82edcdb7fc318c8021ca87c3f22a1b2b0c9e9b26caa4489b93c85`。receipt、creation/runtime 指纹、immutable owner、EIP-1967 代理槽、RouteFi 固定路线与 state override 三阶段测税均已通过。用户充值交易 `0xc3384e59cb079b2cd4783dff91307ac4a62fa3f73ed24e53eaafd806f0fc8c07` 已转入精确 `0.0001 ETH`，funded 门禁确认真实余额测税前后不变，Ethereum 已进入生产可选 Registry。

## 链级差异

- 构造函数强制 `block.chainid == 1`。
- WETH：`0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`。
- Chainlink ETH/USD：`0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419`，8 decimals，最大陈旧时间 `3600` 秒。
- Ethereum 是 L1，不依赖 Sequencer Uptime Feed；`_isSequencerReady()` 保留为显式、纯函数的 L1 通过分支。
- QuoteEngine 与 SwapExecutor 不固化进 runtime，继续由前端随 Route 参数传入，并检查非零地址和 runtime code。
- 固定测税样本为 `0.0001 ETH`；部署后由用户决定并执行充值，验证脚本不会充值。

## 部署候选指纹

- 预期网络：Ethereum Mainnet / Chain ID `1`。
- 预期部署账户与 immutable owner：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
- 构造参数：无。
- Solidity：`0.8.34`。
- optimizer：enabled，runs `200`。
- `viaIR=true`。
- `metadata.appendCBOR=false`。
- 源码 SHA-256：`1d0c29d170d177aaf462d71079dbb6d893f8cb512aa17db8fecc5a1ffa1d42b0`。
- creation bytecode：`14,376 bytes`，Keccak-256 `0x95d86281338e20d5db9053d2910a35cd6e1c6d917046fa3030cc625977db059e`。
- 注入预期 owner 后的 runtime：`14,298 bytes`，Keccak-256 `0x5dba763597fd634a9a92fa1ddf97d7d5f2c15564a610dd8cfe64a3b439b1cb62`。

任何源码、编译器、optimizer、viaIR、metadata 或部署账户变化都会改变指纹，必须重新执行全部部署前验证。

## 只读验证

```bash
pnpm run validate:handler:ethereum:price
pnpm run validate:handler:ethereum:security
pnpm run validate:handler:ethereum:funded
pnpm run test:handler:ethereum-withdraw
```

一次运行完整部署前门禁：

```bash
pnpm run validate:handler:ethereum
```

验证仅执行编译、`eth_call`、链上只读和 `stateOverride`，不会部署、签名、充值或广播交易。普通 security 门禁允许余额处于充值前的 `0` 或精确 `0.0001 ETH`；`validate:handler:ethereum:funded` 专门要求已充值精确样本。临时报告写入 `.tmp/ethereum-handler-route-aware-latest.json`，不提交编译 artifact。

最近一次部署前验收还确认了 RouteFi Exact Input、Exact Output、`hashRoute` 与 SwapExecutor 两个固定 Route 提交 selector；USDC、USDT、DAI 的 15 个质量样本全部通过，最大偏差 `119 bps`。

## 已完成的用户部署

1. Ethereum Mainnet Handler：`0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155`。
2. 部署交易：`0x4a630875d0f82edcdb7fc318c8021ca87c3f22a1b2b0c9e9b26caa4489b93c85`。
3. 部署账户及 immutable owner：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
4. 用户充值交易：`0xc3384e59cb079b2cd4783dff91307ac4a62fa3f73ed24e53eaafd806f0fc8c07`，金额精确为 `0.0001 ETH`。
5. `pnpm run validate:handler:ethereum:funded` 已通过；验证脚本没有签名或广播交易。

## 部署后提款

提款工具只有在部署记录已写入真实地址后才可使用。先复制 `.env.example` 为本地 `.env`，只填写 RPC 与 owner 私钥：

```bash
pnpm run withdraw:handler:ethereum -- --native --confirm-handler <Handler地址>
```

该命令可能广播真实交易；执行前会核对 Chain ID、bytecode、owner、余额和显式 Handler 地址确认。
