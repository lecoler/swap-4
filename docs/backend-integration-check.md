# W 前端直连链上与旧后端弃用边界

更新时间：2026-07-17

## 当前状态

普通兑换的当前接入标准是 RouteFi Onchain V1 Pure Onchain，详见 [`routefi-onchain-integration.md`](routefi-onchain-integration.md)；原始 handoff 已被当前规范吸收，不再作为独立事实源保留。

旧 RouteFi Java 后端 API 询价/签名方案已经弃用，相关前端 client、quote source、token list 调用、旧 token list 缓存兼容和开发代理已移除。普通兑换不再通过 Java 后端获取 preview quote、签名路由、远程代币列表或可提交 calldata，而是由前端直接调用链上 `QuoteEngine` 和 `SwapExecutor`。

项目自有静态 JSON 前端已按稳定 `/manifest.json` 接入：Manifest 直接索引 BSC `chainId=56`、Solana `chainId=-1` 及后续链的代币列表、分链榜单和全局 Banner 等内容寻址 JSON；不设置 token-list 子 Manifest，也不复用旧 `GET /v1/tokens`。资源发布方通过 Bucket API 脚本管理上传、条件更新和局部回滚，不参与询价、签名、session 或交易提交。当前发布契约以 [`backend/static-json-data-backend-integration.md`](backend/static-json-data-backend-integration.md) 为准。

本项目当前范围仅包含静态前端和 `contracts/Handler.sol` 合约；不规划生产后端部署，RouteFi 外部体系中的后台扫块、池子测试或自动注册服务也不属于本项目交付内容。

## 当前使用方案：RouteFi Onchain V1

| 能力 | 当前方案 | 说明 |
| --- | --- | --- |
| 普通兑换询价 | `QuoteEngine` static call | 前端用 `quoteBestExactInput.staticCall` / `quoteBestExactOutput.staticCall` |
| 普通兑换交易 | `SwapExecutor` 钱包交易 | 用户钱包直接向 `SwapExecutor` 发交易 |
| ERC20 授权 | 前端读取 `allowance`，不足时 approve `uint256.max` | spender 是 `SwapExecutor`，是否不足仍按本次所需输入判断 |
| BNB 输入 | `ZERO_ADDRESS` + tx `value` | BNB 用 `0x0000000000000000000000000000000000000000` 表示 |
| 后端角色 | 不在本项目范围内 | 本项目不部署生产后端；普通兑换、Handler 价格和测税均由前端通过链上调用完成 |

当前生产可用链：

| 链 | Chain ID | 状态 |
| --- | --- | --- |
| BNB Smart Chain | `56` | 当前启用 |
| 其他链 | - | 可保留 disabled 配置，不展示交易入口 |

## RouteFi Onchain 合约

| 合约 | BSC 地址 | 前端用途 |
| --- | --- | --- |
| `QuoteEngine` | `0x6B95E50F280E60bd7B8547DAc0777C75DcF388E0` | 询价，只能用 static call；checksum、非空 runtime、Handler 价格/测税回归和真实三跳页面询价已通过 |
| `SwapExecutor / ApprovalSpender` | `0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6` | 用户钱包提交 swap/授权 spender；checksum 与非空 runtime 已验证，本轮未广播真实兑换交易 |
| `Handler` | `0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48` | 当前 BSC 参数化 Handler；runtime/owner/余额、RouteFi 与三个内盘价格、internal/routed 测税均已只读验收 |

前端不要硬编码或暴露 Registry、Adapter、QuoteModule、owner、keeper 或私钥。生产 RPC 事实源是 `src/ecosystems/evm/config/rpc-nodes.json`，内部开发节点只写入 gitignored 的 `rpc-nodes.internal.local.json`；两者均通过 `pnpm rpc:add` / `rpc:verify` 管理，钱包交易仍走用户钱包 provider。

Handler 与普通交易共用当前 RouteFi 配置作为唯一地址来源。前端调用参数化 Handler 的价格或测税方法时传入同一组 `quoteEngine` / `swapExecutor`；后续只更新 RouteFi 地址无需重新部署 Handler，但必须同步更新前端配置并重新执行价格、测税和普通询价门禁。普通交易仍由用户钱包直接向当前 SwapExecutor 提交，不经过 Handler。

## 已弃用：RouteFi Java API 询价方案

| 接口 | 状态 | 旧用途 | 后续处理 |
| --- | --- | --- | --- |
| `POST /v1/client-session` | Deprecated | 创建客户端会话 | 普通兑换不再需要 |
| `GET /v1/tokens?chainId=...` | Removed | 获取旧远程代币列表 | 前端不再接入该接口或旧缓存；当前使用 Manifest 静态 token list、本地常用 token、用户自定义 token 和按需链上 metadata |
| `POST /v1/quote` | Deprecated | 旧询价入口 | 禁止新代码使用 |
| `POST /v1/swap-preview` | Deprecated | 旧 preview quote | 迁移到 `QuoteEngine` static call |
| `POST /v1/signed-quote` | Deprecated | 旧签名 quote | 禁止新代码使用 |
| `POST /v1/signed-multihop-quote` | Deprecated | 获取可提交 calldata | 迁移到 `SwapExecutor` 合约调用 |

## Vite 开发代理

当前没有为 K 线保留开发代理；K 线弹层打开后直接请求 GeckoTerminal Public API。

## 第三方接口

| 服务 | Base URL | 用途 |
| --- | --- | --- |
| GoPlus | `https://api.gopluslabs.io/api/v1` | EVM 代币风险检测；有效方向税率可作为 Handler 缺失时的自动滑点候补 |
| Honeypot | `https://api.honeypot.is/v2` | EVM `IsHoneypot` 风险检测；有效 simulation 方向税率可作为 Handler 缺失时的自动滑点候补 |
| Jupiter Price v3 | `https://lite-api.jup.ag/price/v3` | Solana Swap 上下币 USD 估值；输入有效金额后按当前 mint 批量请求，失败只隐藏 USD 估值，不影响 muskcloud/Jupiter quote 与交易提交 |
| Jupiter Ultra Shield | `https://lite-api.jup.ag/ultra/v1` | Solana JupShield 风险警告检测；仅用于 Solana 非常用代币风险弹层 |
| GeckoTerminal | `https://api.geckoterminal.com/api/v2` | K 线池子发现和 OHLCV；仅在 K 线弹层打开后按当前选择的两个 token 地址请求 |

## 前端处理规则

- 普通兑换默认使用 `QuoteEngine.quoteBestExactInput.staticCall`，再用 `SwapExecutor.swapExactInputWithRoute` 提交。
- `QuoteEngine` 的 quote 函数不是 `view`，前端必须用 static call，不要发送 quote 交易。
- BNB 使用 `ZERO_ADDRESS`；ERC20 输入先检查 `allowance` 是否覆盖本次所需输入，不足时 approve `SwapExecutor` 到 `uint256.max`。
- `BNB <-> WBNB` direct pair 继续由前端 `native-wrap` 流程调用 WBNB `deposit()` / `withdraw(uint256)`，不走 `SwapExecutor`，不需要 ERC20 approve；RouteFi 返回的 `protocolType=5=NATIVE_BRIDGE` 仅作为兼容展示和调试能力处理。
- `BNB / WBNB / ETH / USDT / USDC / USD1 / FIST` 是当前 RouteFi common/base token；BSC ETH 为已验证的 Binance-Peg Ethereum Token `0x2170Ed0880ac9A755fd29B2688956BD959F933F8`。前端必须直接复用 `common-tokens.ts` 作为唯一来源。用户选币导致两侧均为非常用代币时，保留新选代币并把另一侧改为 BNB；`TOKEN_TO_TOKEN_NOT_ALLOWED` 只保留为异常状态的防御性校验。
- 新开盘池子只做 quote 轮询，不由前端注册池；后台注册逻辑不属于本项目前端+Handler 范围。
- FourMeme / OpenFour / Flap 内盘报价和交易仍由前端直连各自合约，不回退旧 RouteFi Java API。
- FourMeme / OpenFour / Flap 池子类型判断统一使用 Handler `detectTokenPoolTypes`；前端不再读取或缓存 token `owner()`，Handler 确认后才读取 `_tokenInfos`、OpenFour `tokens()` / `tokenPhase()` 或 Flap `getTokenV7` 做募集币校正。
- Swap 周期 USD 现价统一使用 Handler `getTokenPrices` 的 direct `eth_call`，逐调用设置 viem `batch:false`，并与 RouteFi quote 使用独立 1500ms 调度；该方法不是 `view`，调用方仍不得发送真实交易。其他多项普通读取才继续使用 Multicall3。
- Handler 读取 FourMeme、OpenFour、Flap 内盘价时，必须把协议返回的募集币 X18 单价按实际 quote asset 换算为 USD X18；原生 BNB / WBNB 使用 BNB/USD oracle，其他 quote asset 使用 RouteFi USD 参考价，换算失败返回 0。
- Handler `simulateTokenTaxes` 只允许前端用 `eth_call/staticCall` 调用；当前前端传 `msg.value=0`，使用 Handler 合约预充值余额中的固定 `0.001 BNB` 样本额，不依赖用户钱包 BNB 余额。fresh Handler 当前方向税率优先参与自动滑点；无有效 Handler 税率时使用 GoPlus/Honeypot 方向税率平均候补，两者都不可用才临时回退手动滑点。测税不改写交易 route 或 calldata，也不与第三方做一致性验证。
- GoPlus、Honeypot、Jupiter Price v3、Jupiter Ultra Shield、Handler 当前价、Handler 测税、GeckoTerminal K 线接口与 RouteFi Onchain / Solana muskcloud 询价解耦，失败时不阻塞普通询价；K 线不使用 RouteFi route/pool 或 MuskSwap 后端数据。
- 普通 Swap 最优报价完全交由 RouteFi / Handler 合约能力处理，前端不做多源最优报价竞价。

## 已知边界

- 旧 RouteFi Java API 只在本文件和 `docs/routefi-onchain-integration.md` 中作为 deprecated 历史说明保留，`src` 中不应再出现旧 `/v1/swap-preview` 或 `/v1/signed-multihop-quote` 调用。
- RouteFi Onchain 当前仅 BSC 可用；其他链必须 disabled。
- Exact output 不是默认推荐路径，部分 V4 / Infinity 路由可能返回 `UNSUPPORTED_EXACT_OUTPUT_PROTOCOL`。
- 新盘可能短暂返回 `NO_ROUTE` 或 `QUOTE_FAILED`，前端应轮询真实 quote，不能伪造报价。
