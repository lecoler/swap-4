# PGP Handler

本目录包含 PGP 主网（Chain ID `860621`）专用的 BTCD stable-anchor Handler、
部署前后只读验证、部署记录与资产提取工具。当前 V2 Handler 已部署并收到
精确 `10 PGA`，科学计数现价、真实余额及买入/卖出/转账三阶段测税已通过
三个 RPC 验收，前端生产入口已切换到 V2。上一版 Handler 主币已于 2026-08-13
提取并回读为零，历史地址仅保留在迁移快照中审计。

## 信任边界

- Native PGA/WPGA 展示价来自 PGPSwap V2 的 BTCD/WPGA reserves，并把
  `1 BTCD = 1 USD` 作为用户批准的展示价信任锚；这不是 Oracle 价格。
- BTCD 是可升级 Proxy，治理方仍可能升级、增发或发生脱锚。Handler 固定
  校验 Proxy、当前 implementation、ProxyAdmin runtime/codehash 与
  EIP-1967 implementation/admin 关系，任一漂移即隐藏全部现价。
- 主锚 BTCD reserve 必须至少为 `100,000 BTCD`，并通过 BTCD/FIST 与
  WPGA/FIST 三池交叉检查；偏差超过 `500 bps` 时 fail-closed。
- Pair 只通过 Factory `getPair` 获取，不使用 CREATE2、init code hash 或
  硬编码 Pair 地址。
- 所有价格只允许前端展示，不得用于 Swap `minOut`、结算、清算、授权或
  任何资金安全决策。

## 链级依赖

除当前 RouteFi 合约外，以下链级依赖已通过 EIP-55、PGP Explorer 与三个独立 RPC 的非空 runtime 核验：

- WPGA：`0x1369a5f999618607bB0bb92892Ef69e2233F88f8`
- FIST：`0x800E5c441b84a3E809E2ec922BeEE9f32f954B11`
- BTCD Proxy：`0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B`
- BTCD implementation：`0x0F0c7369887fB5d87f097803EBd9f73c34239E3a`
- BTCD ProxyAdmin：`0x6dc683EC0259f58E0a7f66D3C97aa01Bc5511BF1`
- PGPSwap V2 Factory：`0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681`
- RouteFi QuoteEngine：`0x297322d895026FAEf94f3C0d2581685cBA470a8A`
- RouteFi SwapExecutor：`0x4e5F22A5f904DA446113D6F489169fc488F523D4`

当前 RouteFi 地址由用户提供并由用户确认；依照迁移要求，本次未在仓库中重新执行链上验证。

独立复核入口统一使用 `https://pgp.elastos.io/address/<完整地址>`。BTCD
Proxy 的当前 implementation 和 admin 还会由验证脚本通过 ProxyAdmin
只读接口复核，不能只依赖文档记录。

## 能力与安全约束

- `getTokenPricesV2` 复用 internal-anchor 入参并返回 18 位有效数字的
  `mantissa + exponent + status` 科学计数价格；BTCD 固定为 1 USD，PGA/WPGA
  返回主锚池价格，其他 token 使用约 10 USD 等值 WPGA 独立寻路并优先采用
  完整 V2/V3 pool spot。旧 `getTokenPrices` 仅为兼容入口。
- `simulateTokenTaxesWithRoutes` 只接受严格同池、逐腿反向的 V2/V3 Route。
  不提供 independent-route 测税，也不提供 BSC pool detection。
- 无 `msg.value` 的测税固定消费 Handler 预充值的 `10 PGA` 样本；余额
  必须精确为 `10000000000000000000 wei`，不得自动充值或超额充值。
- immutable owner 独占 `withdrawAllNative` 与 `withdrawAllToken`。提款工具
  在广播前校验 Chain ID、bytecode、owner、余额和模拟结果，并要求
  `--confirm-handler`；ERC-20 还要求 `--confirm-token`。

## 验证命令

```bash
pnpm run validate:handler:pgp:price:candidate
pnpm run validate:handler:pgp:security:candidate
pnpm run validate:handler:pgp:funded
pnpm run validate:handler:pgp
pnpm run test:handler:pgp-withdraw
```

验证使用 Solidity `0.8.34`、optimizer 200、`viaIR=true`、
`evmVersion=paris`、`metadata.appendCBOR=false`。`paris` 是显式兼容门禁，
避免生成 PGP 当前执行层不支持的更新 opcode。

当前 V2 生产指纹：

- 源码 SHA-256：`a10827b3cf6840a34f4df1a339f765e9c1d80cacf64133a98881ef9368319a47`
- creation：19,521 bytes，
  Keccak-256 `0x608b8b686ee2532f3738dbcc1b03973436b76be94718aa8444106a95c06ec579`
- runtime：19,438 bytes，
  Keccak-256 `0x8ed700ea758998dcf94ea900937dc27edef000b000a44da9ebb43dbc12dd7874`
- EIP-170：通过，低于 24,576-byte 上限。

验证报告只写入 `.tmp/`。脚本仅使用 `eth_call`、`eth_getCode`、
`eth_getStorageAt` 和 state override，不签名、不广播交易。

## 已验收部署

- Handler：`0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3`
- 部署交易：
  `0xdd4ff97eec7896b7107c4a22272df301baa3baee86922ee39f26f280ae2c27d9`
- 部署区块：`7946364`
- immutable owner / deployer：
  `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`
- creation：19,521 bytes，
  Keccak-256 `0x608b8b686ee2532f3738dbcc1b03973436b76be94718aa8444106a95c06ec579`
- 注入 owner 后的 runtime：19,438 bytes，
  Keccak-256 `0x8ed700ea758998dcf94ea900937dc27edef000b000a44da9ebb43dbc12dd7874`
- 三个 PGP RPC 对交易、receipt、runtime、owner、余额和 EIP-1967
  implementation/admin/beacon 零槽的结果一致；地址也可由 deployer nonce 0
  精确推导。
- PGP Explorer API 确认交易成功、创建地址和 creator 一致。

当前部署地址与 Arbitrum V2 Handler 恰好相同，是同一个 owner 在两条链上
使用相同 nonce 进行 CREATE 部署产生的链级地址重合；两条链的交易、runtime
和配置仍分别验证、分别记录，不能跨链替代。

## 已验收充值

- 充值交易：
  `0x75573a4f34835a8e02e406e0e27498e7ef5b454760aa5ee8f4cfe56e00e9b52f`
- 充值发送方：
  `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`
- 收款 Handler：
  `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3`
- 交易为 `input=0x` 的 Native PGA 转账，金额与 Handler 当前余额均精确为
  `10000000000000000000 wei`（`10 PGA`）。
- 三个 RPC 均返回成功 receipt、相同交易字段与 19,438-byte Handler
  runtime；真实余额 FIST 买入、反向卖出、转账三阶段返回
  `statusBits=7`、`failedStage=0`，调用前后链上余额保持不变。

`pnpm run validate:handler:pgp:funded` 会同时复核部署、充值、依赖
codehash、stable-anchor、精确余额和真实 funded 三阶段测税。

本仓库中的验证脚本不会代用户充值、签名或广播交易。

## 提款

部署记录完成后，从 `.env.example` 创建本地 `ca/pgp/.env`，只填写 RPC
和 owner 私钥。以下命令会产生真实链上交易，必须由 owner 人工执行：

```bash
pnpm run withdraw:handler:pgp -- --native --confirm-handler <完整Handler地址>
pnpm run withdraw:handler:pgp -- --token <完整代币地址> --confirm-token <同一地址> --confirm-handler <完整Handler地址>
```
