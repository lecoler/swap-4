# Robinhood RouteFi Handler

本目录包含 Robinhood（Chain ID `4663`）专用的 RouteFi Handler、候选验证、部署记录和资产提取工具。前端已切换到完成部署、固定充值与真实余额门禁的价格 V2 Handler `0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1`。旧 V1 Handler `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` 仅保留在迁移快照中供回滚与未来提取主币；当前未执行提取。

## 固定依赖

- 原生币：ETH；外部 RouteFi 参数使用零地址。
- WETH：`0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73`（[Robinhood 文档](https://docs.robinhood.com/chain/contracts/)）。
- Chainlink ETH/USD：`0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9`，8 decimals，最大陈旧时间 `86400` 秒（[Feed Directory](https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json)）。
- Uniswap V4 PoolManager：`0x8366a39CC670B4001A1121B8F6A443A643e40951`。
- Uniswap V4 StateView：`0xF3334192D15450CdD385c8B70e03f9A6bD9E673b`（[Uniswap V4 deployments](https://developers.uniswap.org/docs/protocols/v4/deployments)）。
- RouteFi QuoteEngine：`0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433`。
- RouteFi SwapExecutor：`0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f`。

Handler 不存储 RouteFi 合约地址，每次调用由前端传入，并要求 QuoteEngine 与 SwapExecutor 均存在 runtime code。Robinhood 当前未接入 Sequencer Uptime Feed；价格结果只用于展示，Oracle 不可用时返回结构化不可用状态，不影响 RouteFi 报价或交易。

## 功能边界

- `getTokenPrices`：用 ETH/USD Oracle 建立美元锚点，优先从 V2/V3/V4 池状态计算 `POOL_SPOT`；池读取失败时降级为 `QUOTE_ESTIMATE`。
- `getTokenPricesV2`：保留相同状态和来源，但用 `mantissa × 10^exponent10` 返回 USD 价格，避免小于 `1e-18 USD` 的真实正价格被 X18 截断为零；旧入口继续保留用于回滚兼容。
- `simulateTokenTaxesWithRoutes`：用于可严格反转的 V2/V3 路线；校验结构、Route hash、canonical adapterData 和正反路线一致性。
- `simulateTokenTaxes`：用于 Robinhood V4 路线，买入和卖出分别向 QuoteEngine 发现当前最优路线；前端只允许链 Profile 白名单中的 `protocolType = 4` 使用该入口。
- 测税输入固定为 `0.0001 ETH`。返回通过 `TaxSimulationResult` revert 携带，整个买入、转账和卖出过程在 `eth_call` 中回滚。
- `withdrawAllNative` / `withdrawAllToken`：仅 immutable owner 可调用，收款地址固定为 owner。

价格仅供 UI 展示，不得用于 `minOut`、授权、清算或其他资金安全决策。

## 候选验证

```powershell
pnpm run validate:robinhood:candidate
pnpm run validate:handler:robinhood:price:candidate
pnpm run validate:handler:robinhood:security:candidate
pnpm run test:handler:robinhood-withdraw
pnpm run test:handler:robinhood-deploy
pnpm run test:handler:robinhood-fund
```

候选验证仅执行编译、链上只读、`eth_call` 和 `stateOverride`，不会部署、签名、充值或广播交易。当前门禁已覆盖：

- Oracle 正常、陈旧与非法 round；无 Sequencer 外部调用；
- V2/V3 `POOL_SPOT`、`QUOTE_ESTIMATE` 回退、批量隔离和 Route hash；
- V2/V3 paired-route 与买入、转账、卖出三阶段测税；
- V4 adapterData 解码、官方 PoolManager、官方 StateView、WETH/native 规范化、`POOL_SPOT` 和 independent-route；
- owner、提款、恶意执行器、错误 sample、错误 Route 和余额回滚；
- 官方 RPC runtime、WETH/USDG 元数据、RouteFi V2/V3、EIP-1559、Batch、CORS 与 WSS；部署地址另以 Blockscout 交叉核验。

价格 V2 的 Robinhood 专用回归样本为 Monkey
`0x8156EDd920Be55E364B49Cb95d2b3327d16bEF60`（ERC-20，`decimals = 0`）。旧
`getTokenPrices` 对该币返回 unavailable/0；V2 候选 state override 已返回 `OK`、规范化
非零 mantissa 和负十进制指数。门禁不锁定随池状态变化的具体价格，只锁定“有效正值不能
退化为零”。

V4 稳定 fixture 使用真实 Robinhood 池：token `0xe934e36A439C94017B64a3FecE66AF12099aBF50`、pool ID `0xd33c8fd38b06e989cdbd4dffdefab71c4bdd415b24964c8d69e38ff35b068f92`、native/token、fee `10000`、tick spacing `200`。该池的 [Initialize 交易](https://robinhoodchain.blockscout.com/tx/0xd5c74c05e885ec3feed94ccbbc465ab91d687d7660692297011e49676f50e719) 与 StateView 非零 `sqrtPriceX96/liquidity` 用于保证离线回归稳定。

PoolKey 注册后的真实联调使用 LEVCAT `0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc`。严格候选门禁取得 `[1, 4]` V3+V4 Route，SwapExecutor simulation 与 Gas 通过；已部署 Handler 返回 `POOL_SPOT` 正价格，并使用固定 `0.0001 ETH` state override 样本完成买入、转账、卖出三阶段，`statusBits = 7`、`failedStage = 0`。

## 编译与候选指纹

### 价格 V2 部署与充值

- 源码 SHA-256：`e121376ece88b4c3deb3f726380ddc0f8d4b6ae0f35d1294e7ddd126da66ef4b`。
- Creation bytecode：`20,856 bytes`，Keccak-256 `0x7169617a712d601c8c152e454b35da1939f629f37240e1d41b995ee6b24cbe1d`。
- Runtime：`20,777 bytes`；注入预期 owner 后 Keccak-256 `0xc3f6c02bee0eb19b7bd06ce28f0b6bd6c3bde3ed02828eeb60e3a554f737e0e3`。
- 最近一次只读部署估算：`4,583,301 gas`；20% 上限为 `5,499,962 gas`。Gas 与费率必须在真正发送前重新预览。
- Handler：[`0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1`](https://robinhoodchain.blockscout.com/address/0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1)。
- 部署交易：[`0x8c5343f6d51b02ffc71092db8afdf4865663662f4ed2e62db5e1ef1addeb69b2`](https://robinhoodchain.blockscout.com/tx/0x8c5343f6d51b02ffc71092db8afdf4865663662f4ed2e62db5e1ef1addeb69b2)，区块 `34385235`。
- 首次验收：receipt 成功、直接创建、value `0`、owner/creation/runtime 全部匹配，EIP-1967 implementation/admin/beacon 槽均为零，余额为零；Monkey V2 返回 `OK` 且非零。
- 充值交易：[`0x5c6f9b74f4dbc1b323e9e4105ea25c769f621623cf7f9dab594b18588f16323c`](https://robinhoodchain.blockscout.com/tx/0x5c6f9b74f4dbc1b323e9e4105ea25c769f621623cf7f9dab594b18588f16323c)，区块 `34390558`。
- 充值验收：owner 以空 calldata 直接转入 `100000000000000 wei`（`0.0001 ETH`）；receipt、目标地址、金额、runtime 与链上余额均匹配。
- 前端切换：commit `1c92a751b84766e8414c0a1857f556ccf557a638`；当前 Profile 使用 `robinhood-handler-v2-scientific-price` 与 `usd-scientific-v2`。

以下安全脚本默认只预览。它们仅让 Node 进程从 `ca/robinhood/.env` 使用私钥派生公开
owner 地址，不会输出私钥或凭据 URL；没有 `--execute` 和完全匹配的新鲜 preview hash
时不会创建钱包客户端或广播：

```powershell
pnpm run preview:handler:robinhood:deploy
pnpm run preview:handler:robinhood:fund
```

部署与充值必须分成两笔独立确认。新 Handler 的固定充值额为合约与前端 profile 共同锁定
的 `100000000000000 wei`（`0.0001 ETH`），不是复制旧 Handler 当前的额外余额。

### V1 历史生产指纹

- Solidity：`0.8.34`。
- Optimizer：开启，runs `200`。
- `viaIR: true`。
- `metadata.appendCBOR: false`。
- 预期部署账户与 immutable owner：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
- 源码 SHA-256：`08cce38a36947842ec06d30fe7c63c201547f7e8fd4636e9efa9ea67e732b5f5`。
- Creation bytecode：`18,819 bytes`，Keccak-256 `0x893d328b2009323ac93598620e4c957733623119c03904fc5264ae047ad24c78`。
- Runtime：`18,740 bytes`；注入预期 owner 后 Keccak-256 `0x59b63d4a8ca8a4c98b04e3e58e13f37b688d07a5a137f6748c52954aa5ecf653`。
- 未注入 immutable owner 的编译器 runtime 模板 Keccak-256：`0xe6953e4f71f3bf6670c60571154797b7c13a24535fcb8aef8f70a398bcb7d69f`。

最近一次只读估算为 `4,184,879 gas`；候选脚本按 20% 余量给出 `5,021,855 gas`。当次建议最大费用为 `0.0378816 gwei`、理论最大成本约 `0.000190235902368 ETH`。Gas 和费率会随链状态变化，部署前必须重新运行 security candidate，并以钱包当时的预估和用户确认值为准。

## V1 历史部署验收

- Handler：[`0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`](https://robinhoodchain.blockscout.com/address/0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17)
- 部署交易：[`0x6b8c2d26afaca0aaae1eb8d7beacebd15a465c2c60fd5c0756739bebdcbc27a5`](https://robinhoodchain.blockscout.com/tx/0x6b8c2d26afaca0aaae1eb8d7beacebd15a465c2c60fd5c0756739bebdcbc27a5)
- 区块：`30028438`
- 部署者与 immutable owner：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`
- 部署交易 value：`0 ETH`
- 部署时 Gas used：`4,105,481`
- 状态：receipt 成功；creation input、18,740-byte runtime、owner 和部署时零 value 在两个独立 RPC 上一致。
- owner 注入后的 runtime hash：`0x59b63d4a8ca8a4c98b04e3e58e13f37b688d07a5a137f6748c52954aa5ecf653`

部署后 `security`、`price` 与真实 V4 验证均已通过；仓库验证没有签名或广播交易。候选阶段使用 `eth_call` 的 `stateOverride` 提供固定 `0.0001 ETH` 样本；正式充值确认后，funded 门禁使用真实余额完成 V2/V3 与 V4 测税，并确认调用前后链上余额不变。

用户已确认交易 [`0xae7b431a7a53a23c5a6b85b8f58c44595722f9836770bfb8404eb7c90b71045d`](https://robinhoodchain.blockscout.com/tx/0xae7b431a7a53a23c5a6b85b8f58c44595722f9836770bfb8404eb7c90b71045d) 是正式 `0.0003 ETH` 充值。外层由 `0x489988D19a52A5a2f450F057F4ADEc9028a70edA` 调用 SwapExecutor 的 Exact Output，recipient 为 Handler；requested output 为 `300000000000000 wei`，成功内部到账 `300000173103631 wei`，当前余额为 `0.000300000173103631 ETH`。funded 门禁解码外层 calldata、校验双 RPC 交易与 receipt，并通过 callTracer 核对唯一 SwapExecutor→Handler 内部转账；结果为 `funding=verified:routefi-exact-output`。

## 后续交接

1. 完成用户签名 Swap/Liquidity 验收并记录交易哈希。
2. 完成异常路径与回归验证。
3. 生成生产包并完成线上无缓存验收与回滚点记录。

当前部署清单：

```json
{
  "schemaVersion": 1,
  "chainId": 4663,
  "handlerAddress": "0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1",
  "deploymentTxHash": "0x8c5343f6d51b02ffc71092db8afdf4865663662f4ed2e62db5e1ef1addeb69b2",
  "fundingTxHash": "0x5c6f9b74f4dbc1b323e9e4105ea25c769f621623cf7f9dab594b18588f16323c"
}
```

部署和充值后依次运行：

```powershell
pnpm run validate:handler:robinhood:security
pnpm run validate:handler:robinhood:price
pnpm run validate:robinhood:candidate
pnpm run validate:handler:robinhood:funded
pnpm run validate:handler:robinhood
```

## Owner 资产提取

先从 `.env.example` 创建本地 `.env`，只填写 RPC 和 owner 私钥。旧 Handler 身份固定读取
`migrations/handler-price-v2-mainnet.json`，不再读取会被新部署覆盖的 current deployment
记录。默认命令只生成预览；只有前端切换已记录完成、提供 `--execute`、旧 Handler 完整地址
以及新鲜 preview hash 后才可能广播：

```powershell
pnpm run withdraw:handler:robinhood -- --native --confirm-handler <旧Handler地址>

pnpm run withdraw:handler:robinhood -- --native --confirm-handler <旧Handler地址> --execute --confirm-preview <预览哈希>
```

本次迁移只授权未来提取旧 Handler 主币；ERC-20 提取不在范围内，必须另行明确授权。
Robinhood native 待提取任务现已登记到
`../../scripts/tmp/withdraw-old-handler-native-batch.mjs`。该总入口当前源码锁定，只记录
Robinhood 为 ready；必须等其他六链完成同样迁移并取得用户统一执行命令后，才允许串行
执行七链提取。
