# Handler

`Handler` 是 BSC-only 的展示辅助合约，用于批量检测代币池子类型、批量读取 RouteFi / FourMeme / OpenFour / Flap 的参考现价，并通过 `eth_call/staticCall` 模拟目标 token 的买税、卖税和转账税。

## 部署文件

| 项目 | 值 |
| --- | --- |
| Solidity 文件 | `contracts/Handler.sol` |
| 合约名 | `Handler` |
| 构造参数 | 无 |
| 部署 value | `0` |
| Solidity 编译器 | `0.8.34` |
| Optimizer | `enabled=true`, `runs=200` |
| viaIR | `true` |

## 部署常量

| 名称 | BSC 地址 / 数值 |
| --- | --- |
| QuoteEngine | `0x37c056b6ae981294607a275340e5e14ecc3db319` |
| SwapExecutor | `0xf1a6ed9199bed4332abce3df59bef0e0979b6f12` |
| WBNB | `0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c` |
| BNB/USD Chainlink | `0x0567f2323251f0aab15c8dfb1967e4e8a7d42aee` |
| Uniswap V4 StateView | `0xd13dd3d6e93f276fafc9db9e6bb47c1180aee0c4` |
| FourMeme | `0x5c952063c7fc8610ffdb798152d69f0b9550762b` |
| OpenFour | `0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3` |
| OpenFour Helper | `0x97da82f56fef1a0b974587a48135fa9da2a4e905` |
| Flap | `0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0` |
| 预充值测税样本额 | `0.001 BNB` |

## 编译和验证

- 推荐在 Remix 选择 Solidity `0.8.34`，开启 optimizer，`runs=200`，并开启 `viaIR`。
- 本目录验证脚本通过 solc standard-json 编译，配置同样是 `optimizer.enabled=true`、`runs=200`、`viaIR=true`。
- 普通 solc-js `--bin --abi` 路径可能遇到 stack-too-deep，不作为部署验收方式。
- `contracts/remix.config.json` 只保存 Remix 编译设置，不锁定具体 solc 版本；Remix 里仍要手动确认 compiler 版本是 `0.8.34`。

## 价格口径

- `getTokenPrices` 在 ABI 上是 `nonpayable`，不是 `view`；前端和脚本必须用 `eth_call` / `client.call` 读取，不要发送真实交易。原因是 RouteFi `QuoteEngine.quoteBestExactInput` 在 EVM `STATICCALL` 上下文下会失败。
- `getTokenPrices` 返回 `int256[]`，每个价格都是 USD X18。
- `price > 0` 表示 `1 token = price / 1e18 USD`。
- `price == 0` 表示暂无可用现价、查询失败、协议不支持、oracle 异常或内盘现价字段不可用。
- RouteFi 分支使用 Chainlink BNB/USD 生成约 `$10` 的 WBNB 探针，在 `eth_call` 临时执行中调用 `QuoteEngine.quoteBestExactInput(WBNB -> token)` 获取 route，再读取 route 每段 V2/V3/V4/Infinity 池子状态计算 spot USD X18 参考价。
- V3-like 池读取 `slot0()` 时按 Pancake V3 兼容口径把 `feeProtocol` 解码为 `uint32`，避免 BSC Pancake V3 池在该字段高位非零时解码失败。
- FourMeme / OpenFour / Flap 第一版按各自合约已经给出的 X18 现价口径返回，不额外接入 USDT/USD 或 USDC/USD oracle。

## 模拟测税

`simulateTokenTaxes` 只能通过 `staticCall/eth_call` 使用。它是 `payable` 非 `view` 方法，因为内部需要在临时状态中调用 `SwapExecutor.swapBestExactInput`、ERC20 `approve` 和 ERC20 `transfer`。

BNB 样本资金来源：

- 前端传 `msg.value` 时，要求 `msg.value == buyParams.amountIn`，并使用该值。
- `msg.value == 0` 时，使用合约预充值余额里的固定 `0.001 BNB` 样本额。

部署后可以手动向合约转入 `0.001 BNB`。`eth_call` 不会消耗该余额；余额不足时，买入阶段会失败并通过 `TaxSimulationResult` 返回“模拟失败”。

当前合约不包含 owner 或 withdraw 入口。预充值的 `0.001 BNB` 应视为长期锁定的小额样本资金；如果后续需要可回收资金，应先新增带权限控制的提取计划再重新部署。

测税结果是 Handler 合约视角，不等于用户 EOA 真实交易视角。遇到合约地址限制、白名单、黑名单、冷却期、反机器人、最大钱包或最大交易额规则时，结果只适合作为前端参考展示。

## 限制

- 第一版只支持 BSC。
- 第一版只做目标 token 的 `BNB -> token -> BNB` 样本测税。
- 不支持任意 ERC20 `tokenA -> tokenB` 综合路径模拟。
- RouteFi spot 参考价只用于前端展示，不用于链上清算、抵押、风控或交易保护。
- 如果 QuoteEngine 或内盘合约 ABI 变更，需要同步扩展 `Handler.sol` 和验证脚本。
