# W 前端直连链上与旧后端弃用边界

更新时间：2026-06-26

## 当前状态

普通兑换的当前最新接入标准是 RouteFi Onchain V1，详见 `docs/routefi-onchain-integration.md` 和原始参考 `docs/archive/reference/ca.html`。

旧 RouteFi Java 后端 API 询价/签名方案已经弃用，相关前端 client、quote source、token list 调用和开发代理已移除。普通兑换不再通过 Java 后端获取 preview quote、签名路由或可提交 calldata，而是由前端直接调用链上 `QuoteEngine` 和 `SwapExecutor`。

本项目当前范围仅包含静态前端和 `contracts/Handler.sol` 合约；不规划生产后端部署，也不把 `docs/archive/reference/ca.html` 中提到的后台扫块、池子测试或自动注册服务作为本项目交付内容。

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
| `QuoteEngine` | `0x37c056B6AE981294607A275340e5e14ecc3dB319` | 询价，只能用 static call |
| `SwapExecutor` | `0xF1a6Ed9199BeD4332ABCe3dF59Bef0e0979B6f12` | 用户钱包提交 swap |
| `Handler` | `0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1` | 前端辅助检测：批量池子类型、当前 USD X18 参考价、`eth_call/staticCall` 测税 |

前端不要硬编码或暴露 Registry、Adapter、QuoteModule、owner、keeper 或私钥。读取型 RPC 的普通 HTTP/WSS URL 节点和 NodeReal key 统一在 `src/config/node.ts` 按 `chainId` 管理；每个 NodeReal key 单独声明支持的 `http` / `wss` transport，其中 `http` 表示 HTTPS JSON-RPC endpoint，钱包交易仍走用户钱包 provider。

## 已弃用：RouteFi Java API 询价方案

| 接口 | 状态 | 旧用途 | 后续处理 |
| --- | --- | --- | --- |
| `POST /v1/client-session` | Deprecated | 创建客户端会话 | 普通兑换不再需要 |
| `GET /v1/tokens?chainId=...` | Deprecated for quote flow | 获取后端代币列表 | 代币列表后续按独立 token registry 方案维护 |
| `POST /v1/quote` | Deprecated | 旧询价入口 | 禁止新代码使用 |
| `POST /v1/swap-preview` | Deprecated | 旧 preview quote | 迁移到 `QuoteEngine` static call |
| `POST /v1/signed-quote` | Deprecated | 旧签名 quote | 禁止新代码使用 |
| `POST /v1/signed-multihop-quote` | Deprecated | 获取可提交 calldata | 迁移到 `SwapExecutor` 合约调用 |

## Vite 开发代理

| 前端路径 | 代理目标 | 当前用途 |
| --- | --- | --- |
| `/musk-api/*` | `https://app.muskcloud.club/*` | 开发环境 K 线接口临时代理 |

## 第三方接口

| 服务 | Base URL | 用途 |
| --- | --- | --- |
| GoPlus | `https://api.gopluslabs.io/api/v1` | 代币风险检测 |
| GeckoTerminal | `https://api.geckoterminal.com/api/v2` | K 线备用数据；Swap 当前 USD 现价已改由 Handler 提供 |
| MuskSwap / HelloDex | `https://app.muskcloud.club` | K 线数据 |

## 前端处理规则

- 普通兑换默认使用 `QuoteEngine.quoteBestExactInput.staticCall`，再用 `SwapExecutor.swapExactInputWithRoute` 提交。
- `QuoteEngine` 的 quote 函数不是 `view`，前端必须用 static call，不要发送 quote 交易。
- BNB 使用 `ZERO_ADDRESS`；ERC20 输入先检查 `allowance` 是否覆盖本次所需输入，不足时 approve `SwapExecutor` 到 `uint256.max`。
- `BNB / WBNB / USDT / USDC` 是当前 base token；两个 token 都不是 base token 时提示 `TOKEN_TO_TOKEN_NOT_ALLOWED`。
- 新开盘池子只做 quote 轮询，不由前端注册池；后台注册逻辑不属于本项目前端+Handler 范围。
- FourMeme / Flap 内盘报价和交易仍由前端直连各自合约，不回退旧 RouteFi Java API。
- FourMeme / OpenFour / Flap 池子类型判断统一使用 Handler `detectTokenPoolTypes`；前端不再读取或缓存 token `owner()`，Handler 确认后才读取 `_tokenInfos`、OpenFour `tokens()` / `tokenPhase()` 或 Flap `getTokenV7` 做募集币校正。
- Swap 当前 USD 现价统一使用 Handler `getTokenPrices` 的 `eth_call` 批量结果；该方法不是 `view`，但已通过 BSC 样本验证可作为普通 Multicall3 `aggregate3` item 由 `queueReadMulticall` 包装，调用方仍不得发送真实交易。
- Handler `simulateTokenTaxes` 只允许前端用 `eth_call/staticCall` 调用；当前前端显式传入 `0.001 BNB` value，暂不走合约预充值路径；结果只作为交易详情参考，不参与滑点保护、按钮阻断或交易 calldata。
- GoPlus、Handler 当前价、Handler 测税、GeckoTerminal K 线接口与 RouteFi Onchain 询价解耦，失败时不阻塞普通询价。
- 普通 Swap 最优报价完全交由 RouteFi / Handler 合约能力处理，前端不做多源最优报价竞价。

## 已知边界

- 旧 RouteFi Java API 只在本文件和 `docs/routefi-onchain-integration.md` 中作为 deprecated 历史说明保留，`src` 中不应再出现旧 `/v1/swap-preview` 或 `/v1/signed-multihop-quote` 调用。
- RouteFi Onchain 当前仅 BSC 可用；其他链必须 disabled。
- Exact output 不是默认推荐路径，部分 V4 / Infinity 路由可能返回 `UNSUPPORTED_EXACT_OUTPUT_PROTOCOL`。
- 新盘可能短暂返回 `NO_ROUTE` 或 `QUOTE_FAILED`，前端应轮询真实 quote，不能伪造报价。
