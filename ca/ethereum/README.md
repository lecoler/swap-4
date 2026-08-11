# Ethereum Mainnet Handler

本目录是 Ethereum Mainnet（Chain ID `1`）的 RouteFi Handler。当前源码候选由 Base Handler 按链级常量最小改造，采用 internal-anchor 展示价格、严格反向 V2/V3 Route 测税、owner 提款与调用方 RouteFi 合约运行时代码检查。

当前状态：internal-anchor Handler 已部署至 `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042`，部署交易为 `0xb9703769732dc52e36415d812489c029c5c8cdacbfafc3e8c1c3614bf5740c2f`。receipt、creation/runtime 指纹、immutable owner、EIP-1967 代理槽、内部 WETH 锚定价格与 state override 三阶段测税均已通过。充值交易 `0x444e76ee5501a660a84883b60e43f666ada3d05ff2dc639aa77341f14522e797` 已转入精确 `0.0001 ETH`，funded 门禁确认真实余额测税前后不变，前端生产 Profile 已原子切换到新地址、internal-anchor ABI 与 v2 schema。

## 链级差异

- 构造函数强制 `block.chainid == 1`。
- WETH：`0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`。
- Chainlink ETH/USD：`0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419`，8 decimals，最大陈旧时间 `3600` 秒。
- Ethereum 是 L1，不依赖 Sequencer Uptime Feed；`_isSequencerReady()` 保留为显式、纯函数的 L1 通过分支。
- QuoteEngine 与 SwapExecutor 不固化进 runtime。现价方法由前端传入 QuoteEngine 与 token 列表；测税方法由前端传入 `RouteFiContracts` 与固定 Route，并检查非零地址和 runtime code。
- 当前前端 RouteFi Profile 传入 QuoteEngine `0x8d0E9B200739D102EdDfcBA77cb1d702ed8D1032` 与 SwapExecutor `0xE017950655792c18DA965De44394BB19eDa3d309`；二者由用户提供并确认，本次迁移未在仓库内重新执行链上复核，仍只作为调用参数，不改变已部署 Handler runtime。
- 固定测税样本为 `0.0001 ETH`；部署后由用户决定并执行充值，验证脚本不会充值。
- 现价对每个非 ETH/WETH token 使用约 10 美元等值 WETH 独立调用 `quoteBestExactInput(WETH -> token)`。完整 Route 可读 V2/V3 spot 时返回 `POOL_SPOT`；V4/未知 spot 或池读取失败但 Quote 成功时按探测输入/输出返回 `QUOTE_ESTIMATE`。两者都仅用于展示。
- Quote/spot 偏差只保留为诊断，不再作为拒绝正价格的阈值。

## 部署候选指纹

- 预期网络：Ethereum Mainnet / Chain ID `1`。
- 预期部署账户与 immutable owner：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
- 构造参数：无。
- Solidity：`0.8.34`。
- optimizer：enabled，runs `200`。
- `viaIR=true`。
- `metadata.appendCBOR=false`。
- 源码 SHA-256：`5652963a4b32e0034c222a5d6ccdc4cafb0f9da5bc0a8bda2f111bdc09945a1f`。
- creation bytecode：`14,972 bytes`，Keccak-256 `0x8ebd1fb6ec34e2567cbd76bd2e90eb1e62e3455eed0d4641b0bc95424881fe60`。
- 注入预期 owner 后的 runtime：`14,894 bytes`，Keccak-256 `0xa2d25a399b547199c42423e7e23b90145c1cfed09c439bd43dd0d0864da01a61`。

任何源码、编译器、optimizer、viaIR、metadata 或部署账户变化都会改变指纹，必须重新执行全部部署前验证。

## 只读验证

```bash
pnpm run validate:handler:ethereum:price
pnpm run validate:handler:ethereum:price:candidate
pnpm run validate:handler:ethereum:security
pnpm run validate:handler:ethereum:security:candidate
pnpm run validate:handler:ethereum:funded
pnpm run test:handler:ethereum-withdraw
```

一次运行完整部署前门禁：

```bash
pnpm run validate:handler:ethereum
```

验证仅执行编译、`eth_call`、链上只读和 `stateOverride`，不会部署、签名、充值或广播交易。普通 security 门禁允许余额处于充值前的 `0` 或精确 `0.0001 ETH`；`validate:handler:ethereum:funded` 专门要求已充值精确样本。internal-anchor 报告写入 `.tmp/ethereum-handler-internal-anchor-latest.json`，不提交编译 artifact。

当前 internal-anchor 源码已通过 Ethereum PublicNode state override 只读门禁：ETH/WETH 使用 `ORACLE`，USDC/USDT/DAI 使用 `POOL_SPOT`，模拟 V4 路线使用 `QUOTE_ESTIMATE`；调用方 QuoteEngine、无 runtime token、Oracle stale、L1 Sequencer 显式旁路和批次上限门禁均通过。部署地址的 creation/runtime 与该源码完全一致。

2026-07-24 RouteFi 合约切换后再次执行 `pnpm run validate:handler:ethereum`：internal-anchor 价格门禁、已充值 Handler 的固定 Route 三阶段测税和安全向量全部通过，live tax 返回 `statusBits=7`、`failedStage=0`；验证没有部署、签名或广播交易。

## 已完成的用户部署

1. Ethereum Mainnet Handler：`0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042`。
2. 部署交易：`0xb9703769732dc52e36415d812489c029c5c8cdacbfafc3e8c1c3614bf5740c2f`。
3. 部署账户及 immutable owner：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
4. 用户充值交易：`0x444e76ee5501a660a84883b60e43f666ada3d05ff2dc639aa77341f14522e797`，金额精确为 `0.0001 ETH`。
5. `pnpm run validate:handler:ethereum:funded` 已通过；验证脚本没有签名或广播交易。

## 部署后提款

提款工具只有在部署记录已写入真实地址后才可使用。先复制 `.env.example` 为本地 `.env`，只填写 RPC 与 owner 私钥：

```bash
pnpm run withdraw:handler:ethereum -- --native --confirm-handler <Handler地址>
```

该命令可能广播真实交易；执行前会核对 Chain ID、bytecode、owner、余额和显式 Handler 地址确认。
