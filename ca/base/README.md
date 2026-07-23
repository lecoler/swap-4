# Base Handler

本目录当前只包含 route-aware 现价原型和只读验证脚本。

## 安全边界

- 不部署合约，不发送交易，不读取私钥。
- 不修改前端 Handler 地址、ABI 或运行时配置。
- 验证脚本只调用 `eth_call`，并通过 `stateOverride` 临时注入编译后的 runtime。
- `stateOverride` 只影响单次 RPC 模拟，不会改变 Base 链状态。
- RPC URL 从现有 `rpc-nodes.json` 读取；日志只显示 endpoint ID，不打印完整 URL。

## 原型目的

`prototype/RouteAwarePriceHandler.sol` 接收前端已经取得的 RouteFi Quote/Route，只读取 Route 中的池状态并结合 Base ETH/USD Oracle 计算 USD X18 现价。它不会在 Handler 内部调用 `quoteBestExactInput`。

当前原型只覆盖本轮实际出现的：

- Uniswap V2-like
- Uniswap V3-like
- Native/WETH bridge

现价请求当前固定为 `WETH -> token` Exact Input Route。任意交易币对如何复用/补齐 WETH 锚定 Route，属于后续前端原子接入设计，不在本测试原型中提前接线。

Pancake Infinity、Uniswap V4、Custom Router 和其他 family 会返回明确的 `UNSUPPORTED_ROUTE`，不会套用错误的池数学。后续只有取得并核验 Base 对应状态读取地址与真实 Route 样本后才能扩展。

## 已核验的 Base 地址

- WETH：`0x4200000000000000000000000000000000000006`，来源为 Base 官方预部署资料，并已通过链上 bytecode/`decimals()` 复核。
- Chainlink ETH/USD：`0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70`，来源为 Chainlink Base Data Feeds，并已通过链上 bytecode/round/`decimals()` 复核。

RouteFi QuoteEngine 与 SwapExecutor 不固化在 runtime 中，由验证调用传入并检查非零地址和 runtime code。

## 运行

```bash
pnpm run validate:handler:base:price-prototype
```

默认验证 Base 官方 RPC 与 PublicNode。若要同时验证带 Origin 白名单的 NodeReal：

```powershell
$env:BASE_HANDLER_TEST_ORIGIN='https://实际获准的站点域名'
pnpm run validate:handler:base:price-prototype
```

脚本会编译 Solidity `0.8.34 + viaIR + optimizer runs=200 + metadata.appendCBOR=false`，发现四个样本 token 的 WETH 路线，再对每个 endpoint 执行单项、批量、Route hash 篡改和 Gas 阈值门禁。

本原型结果只证明价格数学与 RPC 可执行性，不代表生产合约已完成，也不得把单次实时价格写成长期业务配置。

## 2026-07-23 只读结果

- 原型 runtime 为 `7,379 bytes`，低于 EIP-170；runtime hash 为 `0x34a50739331d2b051b22a8be57872dc7993588070be0f3e734a2a5d631867b39`。
- WAGMI、RUSSELL、GURU、BRIUN 的 V2/V3 逐腿 spot 与合约结果在快照容差内一致，Quote 有效成交比例相对 spot 的偏差分别为 `113 / 110 / 86 / 184 bps`，均通过原型 `3,000 bps` 防御性质量门禁。
- PublicNode 的最小候选门禁为：单项 `100,000–150,000 gas`，四项批量 `300,000 gas`。
- NodeReal 和 Base 官方 RPC 的四个单项及四项批量均在 `500,000 gas` 下返回 `OK` 和正价格，远低于 PublicNode `50,000,000 gas` 上限。
- 从 `https://app.muskswap.club` 真实浏览器 Origin 对 NodeReal 执行同一 `500,000 gas` 四项批量 `eth_call`，HTTP 200，四项状态均为 `OK`。
- 篡改 routeHash 和伪造受哈希保护的 Custom Router 两个负向向量分别返回 `INVALID_ROUTE` 与 `UNSUPPORTED_ROUTE`，没有输出伪价格。
- 全程仅使用 `eth_call/stateOverride`，没有部署、充值、签名或广播交易；前端 `src/`、Base Handler 地址和页面运行链路未修改。
