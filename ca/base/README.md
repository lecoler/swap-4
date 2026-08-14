# Base Handler

本目录包含 Base 主网专用 Handler 源码、部署前后只读验证、外部部署地址记录和资产提取工具。科学计数价格 V2 Handler 已部署至 `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042`，充值固定 `0.0001 ETH` 测税样本并完成前端生产切换；上一版 Handler 主币已于 2026-08-13 提取并回读为零，历史地址仅保留在迁移快照中审计。

## 当前能力

- 当前前端 RouteFi Profile 传入 QuoteEngine `0xfE9A402B9684f0B1899CCc47C9A064B2D09CefD1` 与 SwapExecutor `0xF497cD44341ECeb9127d5B63cf0823e34A7724F0`；二者由用户提供并确认，本次迁移未在仓库内重新执行链上复核，仍只作为调用参数，不改变已部署 Handler runtime。
- `Handler.sol`
  - `getTokenPricesV2(address quoteEngine, address[] tokens)`：QuoteEngine 由前端按当前 Base RouteFi Profile 显式传入，合约不保存任何 RouteFi 地址；返回 `mantissa × 10^exponent10` 科学计数价格。旧 `getTokenPrices` 仅保留回滚兼容。方法通过普通 `call` 执行 QuoteEngine，前端只允许使用 direct `eth_call`。
  - ETH/WETH 直接返回 Chainlink ETH/USD；其他 token 使用约 10 美元等值 WETH 执行独立 `quoteBestExactInput(WETH -> token)`，因此现价不再依赖用户当前交易 Route 或方向。
  - 完整 Route 的 leg 都能读取 V2/V3 pool spot 时返回 `POOL_SPOT`，计算为 `ETH/USD ÷ tokenPerWETH`。V4、Infinity、Custom Router、Native Bridge 或池读取失败但 Quote 有合法正输出时，使用探测 `amountIn/amountOut` 返回 `QUOTE_ESTIMATE` 近似展示价。
  - `quoteSpotDeviationBps` 只作为 `POOL_SPOT` 诊断值，不再因为偏差超过固定阈值拒绝正价格。`QUOTE_ESTIMATE` 的偏差字段固定为 0，避免伪造不存在的 spot 比较。
  - 价格读取先检查 Chainlink Base Sequencer Uptime Feed：Sequencer 停机或恢复后 3600 秒宽限期尚未结束时返回 `SEQUENCER_UNAVAILABLE`，不输出价格。ETH/USD 使用官方 Data Feed Directory 当前列出的 1200 秒 heartbeat，并校验 `startedAt`、`updatedAt`、`answeredInRound` 与正价格。
  - `simulateTokenTaxesWithRoutes`：只接受 V2/V3、1–4 条连续且每 leg 单池的买入 Route 及逐腿同池直接反转卖出 Route；校验两条 routeHash、adapter、venue、pool、fee、poolHops 和规范反向 adapterData 后执行固定路线测税。
  - 不包含 `simulateTokenTaxes` independent-route 入口；Infinity、Uniswap V4、Custom Router、Native Bridge、未知协议和不支持的 route shape 统一不可用，但不影响 RouteFi 正常报价与交易。
  - `withdrawAllNative` / `withdrawAllToken`：仅 immutable owner 可调用，一次提取全部 ETH 或指定 ERC-20，收款地址固定为 owner。
  - 构造函数固定要求 `block.chainid == 8453`，避免在 Remix 选错网络时生成可用的错误链部署。
  - 不包含 `detectTokenPoolTypes`，Base 前端不得发起该读取。
- `deployments/base-mainnet.json`
  - 版本化、外置的 Base Handler 部署记录。
  - 当前已验收地址为 `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042`。
  - 部署交易为 `0xe8cdf20533359340da83fd09300c06322daa7fbc9475dfb141f778c7d0d6ca0d`，充值交易为 `0x903e791cff04dc86e2ef945985ce914a97fdce2d3bb5f553992020d986acfcd4`。
  - Handler 地址不从 `.env` 读取，也不与前端 Handler 配置共用同一个文件。
  - 前端已在独立 `handler-config.ts` 配置同一已验收地址；两份配置仍保持独立来源。
- `.env.example`
  - 仅包含 `BASE_RPC_URL` 与 `PRIVATE_KEY`。
  - `.env` 被 Git 忽略，不得放入 Handler、token 或其他业务地址。

## 安全边界

- 验证脚本只使用 `eth_call`、只读合约调用和必要的 `stateOverride`，不会部署、充值、签名或广播交易；已部署测税向量使用真实预充值余额且不做余额覆盖。
- 外部部署记录与前端配置均填写通过验收的 Base Handler 地址，但运行时互不读取；不得用零地址、BSC 地址或测试地址占位。
- Solidity 固定地址仅包含已核验的 Base WETH、ETH/USD Oracle 与 Sequencer Feed；QuoteEngine 和 SwapExecutor 都由调用方传入，并检查非零和 runtime code。
- 现价的 QuoteEngine、Quote 输出以及测税 Route/RouteFi 合约地址都属于调用方输入。`POOL_SPOT` 与 `QUOTE_ESTIMATE` 都只能用于展示，不得用于成交授权、`minOut`、清算、借贷或其他资金安全判断。
- Base Sequencer Uptime Feed 使用 Chainlink 官方 proxy；该 proxy 当前 aggregator runtime 已验证，但 aggregator 可变化，部署前必须重新核对官方资料、proxy 与当前 aggregator。
- 提款脚本执行前会校验 chainId、Handler bytecode、on-chain owner、余额，并先执行 `simulateContract`。
- 提款脚本只有在操作者手工提供与外部部署记录完全一致的 `--confirm-handler` 后才可能广播；ERC-20 还必须提供完全一致的 `--confirm-token`。

## 验证命令

```bash
pnpm run validate:handler:base:price
pnpm run validate:handler:base:price:candidate
pnpm run validate:handler:base:security
pnpm run validate:handler:base:security:candidate
pnpm run validate:handler:base:funded
pnpm run test:handler:base-withdraw
```

一次执行全部 Base Handler 门禁：

```bash
pnpm run validate:handler:base
```

`price` 脚本使用 Base PublicNode 的 state override 验证 production internal-anchor ABI、调用方 QuoteEngine、spot 优先、quote-estimate 回退和 Oracle/Sequencer 门禁；`candidate` 保留为同一门禁的部署前兼容别名。`security` 同时核对部署交易、creation/runtime、owner、非代理槽和余额；`funded` 额外要求余额精确为 `0.0001 ETH`。需要从真实部署 Origin 额外验证 QuickNode 浏览器 CORS 时：

```powershell
$env:BASE_HANDLER_TEST_ORIGIN='https://实际获准的站点域名'
pnpm run validate:handler:base:price
```

编译配置固定为 `Solidity 0.8.34 + viaIR + optimizer runs=200 + metadata.appendCBOR=false`。临时报告写入 `.tmp/`，不提交 artifact 或 runtime 文件。

## 提款命令

先从 `.env.example` 创建本地 `ca/base/.env`，只填写 RPC 与 owner 私钥。提款工具从已通过部署后验收的 `deployments/base-mainnet.json` 读取 Handler 地址。

提取全部 ETH：

```bash
pnpm run withdraw:handler:base -- --native --confirm-handler <已部署的Handler地址>
```

提取指定 ERC-20：

```bash
pnpm run withdraw:handler:base -- --token <代币地址> --confirm-token <同一代币地址> --confirm-handler <已部署的Handler地址>
```

该命令会产生真实链上交易。脚本仍会在广播前核对完整 EIP-55 Handler 地址、chainId、runtime、owner、余额和模拟结果；没有明确确认参数或余额为 0 时会拒绝执行。

## 部署候选指纹

以下指纹对应当前已部署源码、编译设置和预期 owner。任一源码或编译设置变化后必须全部重新生成：

- 预期网络：`Base Mainnet / chainId 8453`。
- 预期部署账户与 immutable owner：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
- 构造参数：无。
- 源码 SHA-256：`1017d8a107b724d78753eb24fea17d1ce6173fe1cecc4e83cb3842f103fd85eb`。
- creation bytecode：`17,412 bytes`，Keccak-256 `0xf69e63f873ca535b6b708d9e33e1176898cb466b5b7254178dce9bfda2ba16d7`。
- 注入上述 owner 后的预期 runtime：`17,333 bytes`，Keccak-256 `0x1536a600885dc7297254faf5e247374595efc994270c8bb7045ec21185e7dc7b`。
- 编译：Solidity `0.8.34`、optimizer enabled、runs `200`、`viaIR=true`、`metadata.appendCBOR=false`。

## 当前只读结论

- 当前源码已通过 Base PublicNode state override 只读门禁：科学计数 V2 下 ETH/WETH 使用 `ORACLE`，USDC/EURC 使用 `POOL_SPOT`，模拟 V4 路线使用 `QUOTE_ESTIMATE`；零地址/无 runtime QuoteEngine、无 runtime token、Oracle stale、Sequencer down 和超过 20 项批次均按预期拒绝或逐项隔离。
- 已验收部署地址：`0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042`；部署交易 `0xe8cdf20533359340da83fd09300c06322daa7fbc9475dfb141f778c7d0d6ca0d`，receipt success。
- 部署交易为该地址的直接合约创建，发送方与 immutable owner 均为 `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`；creation input 长度和 hash、链上 runtime 长度和 hash 均与本地候选完全一致。
- EIP-1967 implementation、admin、beacon 三个槽均为零，确认不是代理；链上余额已只读确认为固定样本 `0.0001 ETH`。
- 当前科学计数 internal-anchor Handler 的 creation/runtime 为 `17,412 / 17,333 bytes`，低于 EIP-170 的 `24,576 bytes` 上限。
- 合约对真实 USDC/EURC 独立执行内部 WETH 锚定寻路并优先返回池现货比例；EURC 当前 Quote/spot 诊断偏差超过旧 `1000 bps` 阈值时仍返回 `POOL_SPOT`，符合“偏差仅诊断、不拒绝正价格”的规则。
- Base Sequencer Uptime Feed 已通过 Base 官方 RPC 与 PublicNode 的 proxy/runtime/round/aggregator 校验；Sequencer-down 状态覆盖返回 `SEQUENCER_UNAVAILABLE` 和零价格。
- 部署后 USDC 的 `0.0001 ETH` V2/V3 direct-reverse 向量已使用合约真实预充值余额通过买入、卖出、转账三阶段 `eth_call`，`statusBits=7`、`failedStage=0`，调用前后链上余额保持 `0.0001 ETH`。
- 部署后提款只读门禁确认：owner 在零余额时返回 `NoNativeToWithdraw`，非 owner 返回 `Unauthorized`；临时余额覆盖下 owner 成功、非 owner 仍返回 `Unauthorized`，真实链上余额未改变。
- 充值交易 `0x903e791cff04dc86e2ef945985ce914a97fdce2d3bb5f553992020d986acfcd4` 已成功向当前 Handler 转入精确 `0.0001 ETH`；部署前、部署后、充值余额与前端科学计数 ABI 接入门禁均已通过。后续不得自动追加充值或提高样本上限；上一版 Handler 提取已经完成，不得再次广播。
