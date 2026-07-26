# BSC V2 子母币 RouteFi 可执行性复现报告

更新时间：2026-07-27

本文用于复现以下结论：

- Pancake V2 Router 能为 BSC 7 个 common token 找到买入目标子币的池内报价。
- 当前 RouteFi SwapExecutor 只接受本样本中的 BNB/WBNB 两池 Route。
- ETH、USDT、USDC、USD1、FIST 的三池 Route 均在 SwapExecutor 返回
  `NON_BASE_INTERMEDIATE`。
- Router 输出没有包含目标子币买入税。BNB/WBNB 样本的实际到账是 Router 输出的
  `96%`，必须先按实际到账计算 `amountOutMin`。

这是 BSC Mainnet（chainId `56`）只读测试。测试不签名、不发送交易、不更改链上状态，
也不需要私钥、助记词或真实代币余额。

关联文件：

- 复现脚本：
  [`../scripts/dev/validate-bsc-v2-child-common-tokens.mjs`](../scripts/dev/validate-bsc-v2-child-common-tokens.mjs)
- 方案与实现门禁：
  [`plans/bsc-v2-child-token-routing-plan.md`](plans/bsc-v2-child-token-routing-plan.md)
- BSC common token 唯一事实源：
  [`../src/ecosystems/evm/config/profiles/bsc/tokens.ts`](../src/ecosystems/evm/config/profiles/bsc/tokens.ts)
- RouteFi ABI：
  [`../src/ecosystems/evm/domains/routefi/onchain/abi.ts`](../src/ecosystems/evm/domains/routefi/onchain/abi.ts)

## 1. 测试对象

### 1.1 用户提供的子母币

原始输入保持不变：

- child：`0xabe8f9d58a1a84a11b7e8b2c61f08458586b3a72`
- mother：`0x671ecbcb89ee3f85e2199294e723d309d98c4444`

脚本使用 viem `getAddress()` 得到 EIP-55 形式，并通过 BSC RPC 验证 runtime code、
symbol、decimals 和 Pair：

| 角色 | EIP-55 地址 | 链上 metadata | 来源 |
| --- | --- | --- | --- |
| child | `0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72` | `酷马` / 18 | [BscScan](https://bscscan.com/address/0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72) |
| mother | `0x671ECbCb89EE3F85E2199294E723D309d98C4444` | `哭哭马` / 18 | [BscScan](https://bscscan.com/address/0x671ECbCb89EE3F85E2199294E723D309d98C4444) |

child/mother Pancake V2 Pair：

`0x4f9fAd62f65fC95d2E33F2a5Fd34785e21f26d35`
（[BscScan](https://bscscan.com/address/0x4f9fAd62f65fC95d2E33F2a5Fd34785e21f26d35)）。

脚本要求该 Pair 的 `factory()`、`token0()`、`token1()` 分别匹配 Pancake V2 Factory
及 mother/child；不只检查 Pair 地址非零。

### 1.2 BSC common token

测试集合直接对应项目 BSC Token Profile：

| symbol | EIP-55 地址 | decimals | 样本输入 | 说明 |
| --- | --- | ---: | ---: | --- |
| BNB | `0x0000000000000000000000000000000000000000` | 18 | `0.001` | 项目 Native sentinel；Route 起点规范化为 WBNB |
| WBNB | `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` | 18 | `0.001` | [BscScan](https://bscscan.com/address/0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c) |
| ETH | `0x2170Ed0880ac9A755fd29B2688956BD959F933F8` | 18 | `0.001` | Binance-Peg Ethereum Token，[BscScan](https://bscscan.com/address/0x2170Ed0880ac9A755fd29B2688956BD959F933F8) |
| USDT | `0x55d398326f99059fF775485246999027B3197955` | 18 | `1` | [BscScan](https://bscscan.com/address/0x55d398326f99059fF775485246999027B3197955) |
| USDC | `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d` | 18 | `1` | [BscScan](https://bscscan.com/address/0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d) |
| USD1 | `0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d` | 18 | `1` | [BscScan](https://bscscan.com/address/0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d) |
| FIST | `0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A` | 6 | `100` | [BscScan](https://bscscan.com/address/0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A) |

除 Native sentinel 外，脚本会在询价前检查：

1. `getAddress()` 可生成规范 EIP-55 地址；
2. `eth_getCode` 返回非空 runtime code；
3. `symbol()`、`decimals()` 与项目 Token Profile 相同。

这些资产包含原生包装币、Binance-Peg/第三方发行资产。本文只验证项目配置和当前链上
执行行为，不承诺 token implementation 永不升级；复现者应使用测试时的最新区块重跑。

### 1.3 Pancake V2 与 RouteFi 合约

| 角色 | EIP-55 地址 | 来源 |
| --- | --- | --- |
| Pancake V2 Factory | `0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73` | [BscScan](https://bscscan.com/address/0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73) |
| Pancake V2 Router | `0x10eD43C718714eb63D5Aa57B78b54704e256024E` | [BscScan](https://bscscan.com/address/0x10eD43C718714eb63D5Aa57B78b54704e256024E) |
| RouteFi QuoteEngine | `0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95` | [BscScan](https://bscscan.com/address/0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95) |
| RouteFi SwapExecutor | `0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6` | [BscScan](https://bscscan.com/address/0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6) |
| RouteFi V2 Adapter | `0x206C705dbA91981a577cAC8C1F804ecA3B513F87` | [BscScan](https://bscscan.com/address/0x206C705dbA91981a577cAC8C1F804ecA3B513F87) |
| RouteFi VenueRegistry | `0xd41458f01cd4ebfa2aC9Fd544c898cbF8CB00BBD` | [BscScan](https://bscscan.com/address/0xd41458f01cd4ebfa2aC9Fd544c898cbF8CB00BBD) |

Pancake V2 `V2_LIKE` 模板：

```text
protocolType = 0
venueKey     = 0xbed4079be2b2085074c8e018c29e583ba528d02bf887af9ab44f3ec550095725
adapter      = 0x206C705dbA91981a577cAC8C1F804ecA3B513F87
fee          = 25 bps
poolHops     = 1
adapterData  = abi.encode(address[]([tokenIn, tokenOut]))
```

所有上述合约在测试开始时都必须有非空 runtime code，否则脚本立即失败。

## 2. 环境

本次记录环境：

```text
OS      Windows / PowerShell
Node.js v24.14.0
pnpm    11.9.0
viem    2.53.1
```

项目不新增依赖，复用 lockfile 中的 viem。

安装：

```powershell
pnpm install --frozen-lockfile
```

RPC 要求：

- BSC Mainnet，`eth_chainId=0x38`；
- 支持 `eth_call`；
- 支持 `eth_estimateGas`；
- 支持 Geth 风格 state override，包括账户 `balance` 和合约 `stateDiff`；
- 如使用 `BSC_TEST_BLOCK`，还需保留该区块的历史 state；
- 建议至少使用两个独立公共 RPC 交叉运行。

不得把私钥、助记词或带密钥的 RPC URL 写入文档或提交到 Git。

## 3. 运行命令

默认使用 Binance 公共 BSC RPC：

```powershell
pnpm run validate:bsc:v2-child-routes
```

指定其他 RPC：

```powershell
$env:BSC_RPC_URL = 'https://bsc-rpc.publicnode.com'
pnpm run validate:bsc:v2-child-routes
Remove-Item Env:BSC_RPC_URL
```

固定区块复现（RPC 必须保留该区块 state）：

```powershell
$env:BSC_RPC_URL = '<YOUR_BSC_ARCHIVE_RPC_URL>'
$env:BSC_TEST_BLOCK = '112276361'
pnpm run validate:bsc:v2-child-routes
Remove-Item Env:BSC_RPC_URL
Remove-Item Env:BSC_TEST_BLOCK
```

POSIX shell：

```bash
BSC_RPC_URL=https://bsc-rpc.publicnode.com \
  pnpm run validate:bsc:v2-child-routes
```

固定历史区块时，把 RPC 换成自己的 BSC archive endpoint，并增加
`BSC_TEST_BLOCK=112276361`。PublicNode 免费端点会明确拒绝该历史 archive 请求，因此
只应用它复现最新区块，不应用它执行上面的固定历史区块命令。

脚本输出 JSON。预期顶层：

```json
{
  "chainId": 56,
  "diagnosticPlatformFeeBps": 80,
  "slippageBps": 100,
  "regressionOk": true,
  "results": []
}
```

`regressionOk=true` 且进程退出码为 `0` 表示当前预期矩阵成立。任何 token 出现
`TEST_ERROR`、BNB/WBNB 不再 `PASS`，或其余 token 不再返回预期结构性错误，脚本退出码
为 `1`。

未设置 `BSC_TEST_BLOCK` 时，脚本启动后读取一次最新区块号，并把 metadata、storage、
Pair、Router quote、`eth_call` 和 `eth_estimateGas` 全部固定在同一 block，避免活跃池在
storage slot 探测过程中变化。

## 4. 测试算法

### 4.1 金额和平台费诊断值

Exact Input gross amount 使用第 1.2 节样本。

为了复现当前 live RouteFi `FROM_INPUT` 行为，Router 输入暂按：

```text
routerAmountIn = floor(grossAmountIn × 9920 / 10000)
```

即诊断值 `80 bps`。这是从当前 live Quote 观察到的测试输入，不是冻结的生产平台费
常量。正式实现仍必须取得 SwapExecutor 的正式费率和整数取整规则。

### 4.2 候选生成

对每个输入生成并去重以下路径：

```text
input -> child
input -> mother -> child
input -> bridge -> mother -> child
```

`bridge` 依次来自：

```text
WBNB / ETH / USDT / USDC / USD1 / FIST
```

移除路径中存在重复 token 的候选后，每个输入固定得到 7 条候选。每条调用 Pancake V2
Router：

```solidity
getAmountsOut(routerAmountIn, path)
```

单条 revert 只淘汰该候选。有效候选必须满足：

- 返回数组长度等于 path 长度；
- 每个 amount 大于零；
- Exact Input 时以最后一项最大的候选为最优；
- 同输出时优先池跳更少。

本次每个输入均只有 1 条候选成功，故不存在并列排序。

### 4.3 Pair 验证

最优 path 中每组相邻 token 调用：

```solidity
PancakeFactory.getPair(tokenIn, tokenOut)
```

每个 Pair 必须：

- 非零；
- `factory()` 等于
  `0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73`；
- `token0()/token1()` 与当前相邻 token 无序匹配。

本次最优 Route 使用的 Pair：

| Pair | 地址 |
| --- | --- |
| ETH/WBNB | `0x74E4716E431f45807DCF19f284c7aA99F18a4fbc` |
| USDT/WBNB | `0x16b9a82891338f9bA80E2D6970FddA79D1eb0daE` |
| USDC/WBNB | `0xd99c7F6C65857AC913a8f880A4cb84032AB2FC5b` |
| USD1/WBNB | `0x46b9217342CdC50c89FfA84A12Be45b2639eAf4A` |
| FIST/WBNB | `0x3FC593D15c34D2f91cA3b4F2097dDDaF3C4De86C` |
| WBNB/mother | `0x8c46930C8A84dC5f8f9F545bE1E255ce41d0b206` |
| mother/child | `0x4f9fAd62f65fC95d2E33F2a5Fd34785e21f26d35` |

这些 Pair 是当前 Factory 查询结果，不应在生产 Handler 中静态写死；复现脚本每次都会
重新查询和验证。

### 4.4 Route 构造

每个 Pair 构造一个单池 `V2_LIKE` Leg：

```text
protocolType = 0
venueKey     = PANCAKE_V2 venueKey
adapter      = RouteFi V2 Adapter
tokenIn      = path[i]
tokenOut     = path[i + 1]
pool         = Factory.getPair(tokenIn, tokenOut)
fee          = 25
adapterData  = abi.encode(address[]([tokenIn, tokenOut]))
poolHops     = 1
```

Route：

```text
legs          = 相邻 Pair 对应的 Legs
poolHopCount  = legs.length
routeHash     = bytes32(0)
```

先使用零 `routeHash` 调用 QuoteEngine pure 方法：

```solidity
hashRoute(route)
```

把返回值写回最终 Route。脚本不调用 `quoteBest*` 或 `quoteRoute*`。

### 4.5 ERC-20 state override

ERC-20 输入需要 SwapExecutor 从调用者执行 `transferFrom`。为避免使用真实钱包和真实
余额，脚本使用只读 state override：

- synthetic caller：`0x0000000000000000000000000000000000000001`；
- synthetic native balance：`10 BNB`；
- ERC-20 synthetic balance：样本输入的 1000 倍；
- 对 SwapExecutor 的 synthetic allowance：`uint256.max`。

不同 token 的 storage layout 可能不同，脚本不写死 balance/allowance slot：

1. 从 Pancake Factory 取得 token/WBNB 参考 Pair；
2. 读取该 Pair 的真实 `balanceOf`；
3. 扫描 `keccak256(abi.encode(pair, slot))`，寻找与真实余额一致的 balance slot；
4. 通过单槽 state override 调用 `allowance(syntheticCaller, SwapExecutor)`，找到
   allowance mapping slot；
5. 注入 synthetic balance/allowance；
6. 再次调用 `balanceOf/allowance` 验证 override 已生效。

这套 slot 扫描仅用于隔离的 RPC 测试，不得复制为生产余额或授权逻辑。

### 4.6 SwapExecutor 判定

Exact Input 参数：

```text
tokenIn   = Native BNB 使用 zero sentinel；ERC-20 使用完整 token 地址
tokenOut  = child
amountIn  = gross sample amount
amountOut = 0
feeMode   = 0 (FROM_INPUT)
recipient = synthetic caller
deadline  = 当前时间 + 3600 秒
```

判定顺序：

1. 使用 `userMinOut=1` 执行 SwapExecutor `eth_call`。
2. 如果成功，解码返回的 `actualOut`。
3. 计算 `minOut=floor(actualOut × 9900 / 10000)`，即税后实际输出再扣 1% 滑点。
4. 使用相同 Route 和 `minOut` 执行 `eth_estimateGas`。
5. Gas 估算成功才记为 `PASS`。
6. `userMinOut=1` 仍 revert，记录合约原始错误并记为 `FAIL`。

不能用 Router 税前输出直接计算 `minOut`，也不能通过循环降低 `minOut` 直到通过来制造
成功结果。

## 5. 2026-07-27 结果

下表记录第二个公共 RPC 在区块 `112276361` 的结果。Router output 会随储备变化，结果
分类、Route 形状和 `routeHash` 才是复现重点。

| 输入 | 唯一可报价 path | hops | `routeHash` | Router output | 实际执行 |
| --- | --- | ---: | --- | ---: | --- |
| `0.001 BNB` | `WBNB -> mother -> child` | 2 | `0x54dd930e01fc31b06441aba8270ae5608e1998ea4b834a143f5df9fe2f567f90` | `444.086231943992805829` | `PASS`，actual `426.322782666233093596`，Gas `1,038,565` |
| `0.001 WBNB` | `WBNB -> mother -> child` | 2 | `0x54dd930e01fc31b06441aba8270ae5608e1998ea4b834a143f5df9fe2f567f90` | `444.086231943992805829` | `PASS`，actual `426.322782666233093596`，Gas `1,060,464` |
| `0.001 ETH` | `ETH -> WBNB -> mother -> child` | 3 | `0x705b27234b278f8e96d279b6107e59f98c068a3df81a6beb4b68c112267f6f67` | `1481.905872375096257367` | `FAIL: NON_BASE_INTERMEDIATE` |
| `1 USDT` | `USDT -> WBNB -> mother -> child` | 3 | `0xa5bdbca669915b5613e15286bd9e65a32164b69dd2f7200441724e953175a10d` | `772.244145330115554128` | `FAIL: NON_BASE_INTERMEDIATE` |
| `1 USDC` | `USDC -> WBNB -> mother -> child` | 3 | `0xb8444410519bbc75f20dcda50ed7fcccfcbe3926d9b571c64769d8ab05763298` | `773.188655048115842276` | `FAIL: NON_BASE_INTERMEDIATE` |
| `1 USD1` | `USD1 -> WBNB -> mother -> child` | 3 | `0x2a2aa8e11f69731a9557c78aea784a41bfaeae2db88f906e9838a572885148a8` | `772.768048423831373029` | `FAIL: NON_BASE_INTERMEDIATE` |
| `100 FIST` | `FIST -> WBNB -> mother -> child` | 3 | `0x027e700d425f77571bc0807f895e18f11c4f5d0adec512090daa3b8c5de83885` | `18584.124640789548494949` | `FAIL: NON_BASE_INTERMEDIATE` |

双 RPC 交叉验证：

| RPC | 区块 | BNB/WBNB | 其他 5 个 common token |
| --- | ---: | --- | --- |
| Binance 公共 BSC RPC | `112276171` | `PASS` | `NON_BASE_INTERMEDIATE` |
| PublicNode BSC RPC | `112276361` | `PASS` | `NON_BASE_INTERMEDIATE` |

随后将正式复现脚本加入仓库后，在区块 `112277279` 再次运行，仍得到相同分类：

- BNB Gas：`1,038,538`；
- WBNB Gas：`1,060,437`；
- BNB/WBNB `actualVsRouterBps=9600`；
- ETH、USDT、USDC、USD1、FIST：
  `FAIL: NON_BASE_INTERMEDIATE`；
- `regressionOk=true`。

Gas 和 output 的小幅变化来自测试区块与池储备变化，不代表算法不确定。

## 6. 结论

### 6.1 Handler 寻路

Handler 候选生成和 Pancake Router 报价本身没有漏路：

- 7 个 common token 都找到唯一有效 Pancake V2 path；
- Pair、Factory、token 顺序、Leg 模板和 `routeHash` 全部可以确定性构造。

但 Handler 不能把“Router 最优 path”直接等同于“RouteFi 最优可执行 path”。

### 6.2 RouteFi 执行拓扑

当前样本中：

- base 输入 BNB/WBNB 的两 Leg Route 可执行；
- 其他 ERC-20 输入必须先到 WBNB，再经过 mother 到 child，形成三 Leg Route；
- 当前 SwapExecutor 对这五条三 Leg Route统一返回 `NON_BASE_INTERMEDIATE`。

因此当前 child/mother 配置只能对外声明支持 BNB 和 WBNB 买入。其他 common token 必须
由 Handler 在候选阶段返回 `UNSUPPORTED_TOPOLOGY`，不能生成 FinalQuote。

### 6.3 税后金额

BNB/WBNB 的 `actualOut` 是 Router output 的 `96%`。Router 结果是税前池公式输出，不能
直接作为用户接收量或 `amountOutMin`。

生产流程必须：

1. 构造已验证 Route；
2. 使用同 Route、同主动金额取得实际税后输出；
3. 从实际税后输出应用用户滑点；
4. 使用正常保护值执行最终 `eth_estimateGas`。

## 7. 常见复现差异

### `state override` 不受支持

表现通常是 RPC 参数错误、`stateDiff` 被忽略、ERC-20 余额不足或 Allowance 不足。

处理：

- 更换支持 Geth state override 的 BSC RPC；
- 不要改用真实私钥或给 synthetic caller 真实充值；
- 检查脚本输出是否出现 `STATE_OVERRIDE_FAILED`、`BALANCE_SLOT_NOT_FOUND` 或
  `ALLOWANCE_SLOT_NOT_FOUND`。

### Router output 与本文不同

正常。Router output 依赖当前 Pair 储备。只要：

- path 和 Pair 一致；
- Route hash 一致；
- BNB/WBNB 通过；
- 其他五个输入仍返回预期结构性错误；
- `regressionOk=true`；

即可视为复现成功。

### `routeHash` 不一致

检查：

- 计算 hash 前 `routeHash` 是否为全零；
- Legs 顺序是否与 path 相同；
- `adapterData` 是否为每个单池的两地址数组；
- `fee=25`、`poolHops=1`、`poolHopCount=legs.length`；
- 是否误把整个多跳 path 塞进一个 Leg；
- 是否调用当前 BSC QuoteEngine pure `hashRoute`。

### BNB/WBNB 返回 `INSUFFICIENT_OUTPUT`

通常表示用 Router 税前输出计算了 `amountOutMin`。应先用 `userMinOut=1` 的只读调用取得
`actualOut`，再按测试滑点计算保护值。生产实现应使用 Route-aware 测税流程，而不是把
`userMinOut=1` 带入真实交易。

### 三 Leg Route 突然通过

这属于值得关注的 RouteFi 行为变化：

1. 确认 chainId、SwapExecutor、Route 和 Pair 没有变化；
2. 使用第二个 RPC 复核；
3. 保存完整 JSON、区块号和 runtime code hash；
4. 不要直接扩大生产支持范围；
5. 先更新执行拓扑向量、方案文档和安全审查。

## 8. 安全边界

- 脚本只执行 RPC read、`eth_call`、`eth_estimateGas` 和 state override。
- 脚本没有钱包连接、签名、私钥读取、`eth_sendRawTransaction` 或
  `eth_sendTransaction`。
- synthetic caller `0x0000000000000000000000000000000000000001` 只存在于隔离的
  RPC 调用上下文，不拥有或接收真实资产。
- BNB/WBNB 的 `PASS` 表示当前区块下完整 Route 可以通过只读执行和 Gas 估算，不等于
  已完成真实主网交易。
- 本文中的 output、Gas、税率观察值是测试快照，不是价格、费用或未来可执行性承诺。
