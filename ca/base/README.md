# Base Handler

本目录包含 Base 主网专用 Handler 候选源码、部署前只读验证、外部部署地址记录和资产提取工具。当前 `handlerAddress` 仍为 `null`，合约尚未部署，也未接入前端运行链路。

## 当前能力

- `Handler.sol`
  - `getTokenPricesWithRoutes`：消费前端已经取得的 WETH 锚定 Route，只读取单池 V2/V3 状态，并结合 Base ETH/USD Oracle 返回 USD X18 参考价格；其他 route family 返回 `UNSUPPORTED_ROUTE`。
  - 价格读取先检查 Chainlink Base Sequencer Uptime Feed：Sequencer 停机或恢复后 3600 秒宽限期尚未结束时返回 `SEQUENCER_UNAVAILABLE`，不输出价格。ETH/USD 使用官方 Data Feed Directory 当前列出的 1200 秒 heartbeat，并校验 `startedAt`、`updatedAt`、`answeredInRound` 与正价格。
  - Quote 有效成交比例相对 Route 池 spot 的偏差上限为 `1000 bps`；超过时返回 `QUALITY_REJECTED` 和零价格。该门禁用于拒绝当前 Route 在探针金额下的明显流动性冲击，不是不可操纵的价格预言机。
  - `simulateTokenTaxesWithRoutes`：只接受 V2/V3、1–4 条连续且每 leg 单池的买入 Route 及逐腿同池直接反转卖出 Route；校验两条 routeHash、adapter、venue、pool、fee、poolHops 和规范反向 adapterData 后执行固定路线测税。
  - 不包含 `simulateTokenTaxes` independent-route 入口；Infinity、Uniswap V4、Custom Router、Native Bridge、未知协议和不支持的 route shape 统一不可用，但不影响 RouteFi 正常报价与交易。
  - `withdrawAllNative` / `withdrawAllToken`：仅 immutable owner 可调用，一次提取全部 ETH 或指定 ERC-20，收款地址固定为 owner。
  - 构造函数固定要求 `block.chainid == 8453`，避免在 Remix 选错网络时生成可用的错误链部署。
  - 不包含 `detectTokenPoolTypes`，Base 前端以后也不得发起该读取。
- `deployments/base-mainnet.json`
  - 版本化、外置的 Base Handler 部署记录。
  - Handler 地址不从 `.env` 读取，也不与前端 Handler 配置共用同一个文件。
  - 部署验收完成后，部署记录与前端配置需在同一发布改动中分别更新；两者仍保持独立来源。
- `.env.example`
  - 仅包含 `BASE_RPC_URL` 与 `PRIVATE_KEY`。
  - `.env` 被 Git 忽略，不得放入 Handler、token 或其他业务地址。

## 安全边界

- 验证脚本只使用 `eth_call`、只读合约调用和 `stateOverride`，不会部署、充值、签名或广播交易。
- Base Handler 地址仍未配置；不得用零地址、BSC 地址或测试地址占位。
- Solidity 固定地址均使用已核验的 Base 地址；QuoteEngine 与 SwapExecutor 由调用方传入，并检查非零和 runtime code。
- Route、Quote 输出和 RouteFi 合约地址都属于调用方输入。当前前端只能传入自身刚取得且上下文仍有效的 RouteFi Quote/Route；Handler 的 spot 价格不得用于成交授权、`minOut`、清算、借贷或其他资金安全判断。
- Base Sequencer Uptime Feed 使用 Chainlink 官方 proxy；该 proxy 当前 aggregator runtime 已验证，但 aggregator 可变化，部署前必须重新核对官方资料、proxy 与当前 aggregator。
- 提款脚本执行前会校验 chainId、Handler bytecode、on-chain owner、余额，并先执行 `simulateContract`。
- 提款脚本只有在操作者手工提供与外部部署记录完全一致的 `--confirm-handler` 后才可能广播；ERC-20 还必须提供完全一致的 `--confirm-token`。

## 验证命令

```bash
pnpm run validate:handler:base:price
pnpm run validate:handler:base:security
pnpm run test:handler:base-withdraw
```

一次执行全部 Base Handler 门禁：

```bash
pnpm run validate:handler:base
```

价格脚本默认验证 Base 官方 RPC 与 PublicNode。验证带 Origin 白名单的 NodeReal 时：

```powershell
$env:BASE_HANDLER_TEST_ORIGIN='https://实际获准的站点域名'
pnpm run validate:handler:base:price
```

编译配置固定为 `Solidity 0.8.34 + viaIR + optimizer runs=200 + metadata.appendCBOR=false`。临时报告写入 `.tmp/`，不提交 artifact 或 runtime 文件。

## 提款命令

先从 `.env.example` 创建本地 `ca/base/.env`，只填写 RPC 与 owner 私钥。只有部署验收后，才把校验过的 EIP-55 Handler 地址写入 `deployments/base-mainnet.json`。

提取全部 ETH：

```bash
pnpm run withdraw:handler:base -- --native --confirm-handler <已部署的Handler地址>
```

提取指定 ERC-20：

```bash
pnpm run withdraw:handler:base -- --token <代币地址> --confirm-token <同一代币地址> --confirm-handler <已部署的Handler地址>
```

该命令会产生真实链上交易。当前外部部署记录为 `null`，因此现阶段会在创建钱包客户端和广播前直接拒绝执行。

## 部署候选指纹

以下指纹只适用于当前源码、编译设置和预期 owner。任一源码或编译设置变化后必须全部重新生成：

- 预期网络：`Base Mainnet / chainId 8453`。
- 预期部署账户与 immutable owner：`0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`。
- 构造参数：无。
- 源码 SHA-256：`fe722ad6cd77b1bbb250be622ea238f43d93ac34a4e8df81f4a0c1d6eafa96ec`。
- creation bytecode：`14,645 bytes`，Keccak-256 `0xf557af10b4ce67a6d2b905e9e2cbd52dac6023e6b33df43d7245b468a5fe640d`。
- 注入上述 owner 后的预期 runtime：`14,566 bytes`，Keccak-256 `0xbf7d6270c4c863b355f71099bc970d3d01e320d2a7bd4a922ad0b0900622206b`。
- 编译：Solidity `0.8.34`、optimizer enabled、runs `200`、`viaIR=true`、`metadata.appendCBOR=false`。

## 当前只读结论

- 完整 Handler 当前 creation/runtime 为 `14,645 / 14,566 bytes`，低于 EIP-170 的 `24,576 bytes` 上限；预期 owner 注入后的 runtime hash 见上节。
- 四个用户提供的 Base token 已通过完整 Handler 的 route-aware V2/V3 价格与跨 RPC Gas 门禁；价格算法使用池现货比例，Quote 输出只作为质量门禁。
- 价格质量矩阵对四个 token 分别执行 `$1 / $10 / $100 / $1,000 / $10,000` 共 20 个真实 RouteFi 样本：17 个在 `1000 bps` 内通过，WAGMI、GURU、BRIUN 的 `$10,000` 浅池/冲击样本分别以 `2346 / 3140 / 3678 bps` 返回 `QUALITY_REJECTED`；最大通过偏差为 `673 bps`。
- Base Sequencer Uptime Feed 已通过 Base 官方 RPC 与 PublicNode 的 proxy/runtime/round/aggregator 校验；Sequencer-down 状态覆盖返回 `SEQUENCER_UNAVAILABLE` 和零价格。
- USDC 的 `0.0001 ETH` V2/V3 direct-reverse 向量已通过买入、卖出、转账三阶段 `eth_call/stateOverride` 模拟，`statusBits=7`、`failedStage=0`。
- 安全向量覆盖 owner、非 owner 提款、ETH/ERC-20 全额提取、返回 false 的 token、Route hash 篡改、V4 不支持、非直接反转、非法 RouteFi 合约和 runtime 大小。
- 部署前合约门禁已经通过；Handler 仍未部署、充值或接入前端。部署必须由用户在 Remix 中手工执行，部署后仍须完成 runtime/owner/ABI/只读行为验收，验收通过前不得填写前端地址。
