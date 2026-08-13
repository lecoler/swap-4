# BSC Cheese 内盘 Handler 接入验证与实施方案

状态：本地 Handler 候选与 BSC 主网只读验证已通过；未部署、未切换前端、未签名或广播交易。

## 结论

Cheese BSC 内盘可以接入现有 Handler，并可复用当前 FourMeme 等内盘使用的共享交易详情
展示结构。不能直接复用 FourMeme 的 ABI、交易 calldata、授权 spender 或曲线计算；Cheese
必须使用自己的 PoolManager 报价和交易方法。

本地候选在现有枚举尾部追加 `CHEESE = 4`，不改变 RouteFi/FourMeme/OpenFour/Flap 的
既有值。Solidity `0.8.34 + optimizer runs 200 + viaIR` 编译后的 runtime 为 `21751`
bytes，低于项目 `23500` bytes 警戒线和 EIP-170 的 `24576` bytes 上限。

## 身份识别

BSC Cheese PoolManager 固定为
[`0xD9CcE715619fA9082d21375B6B37A3a0d99138F4`](https://bscscan.com/address/0xD9CcE715619fA9082d21375B6B37A3a0d99138F4)。
候选 Handler 不依赖 `owner()`，而是同时验证：

1. token 的 `configurator()` 等于上述 PoolManager；
2. `getBondingCurvePoolByToken(token)` 成功；
3. 返回池的 `pool.token` 与请求 token 完全一致；
4. `pool.state == 0` 时返回 `CHEESE = 4`；已发射的 `state == 1` 返回
   `ROUTEFI = 0`，避免继续走已关闭的内盘。

PoolManager 返回 tuple 的最后一项是动态字符串。Handler 只做边界检查并读取 token、
quote token、两侧储备和 state，避免完整动态 ABI 解码增加 runtime。

## 现价口径

进行中池使用 `reserveQuote / reserveBase` 计算每 token 的 quote spot，并按两侧 decimals
归一到 X18。quote token 为 BNB/WBNB 时复用现有 Chainlink BNB/USD；若未来出现 ERC-20
quote token，则复用现有 RouteFi quote-token/USD 分支。Handler 价格只用于 UI 展示，交易
的实际接收量仍必须来自 Cheese 官方 `quoteBuyBondingCurve` / `quoteSellBondingCurve`。

已发射池不再返回 Cheese 价格，Handler 检测回到 RouteFi；两个已发射样本的 RouteFi
科学计数现价均已在同一区块成功读取。

## 主网只读样本结果

验证快照为 BSC block `115678818`。六个用户提供地址均通过 EIP-55、非空 bytecode、
`configurator()`、PoolManager 池反查、状态和税率核验。

| 完整 token 地址 | 预期 | 检测值 | 进度 bps | 买/卖税 bps | 买卖预估 |
| --- | --- | ---: | ---: | ---: | --- |
| `0x6977804F1B60068Fd2F575BfD647a90739c36666` | 进行中/无税 | 4 | 3118 | 0/0 | 均为正数 |
| `0xD012eb2C6bae391DF55cce8Fdd3D642311d66666` | 进行中/无税 | 4 | 3092 | 0/0 | 均为正数 |
| `0xC1ECb71022d432f2DAdF40851784769491df6666` | 进行中/1% | 4 | 1176 | 100/100 | 均为正数 |
| `0xefE808cd97c534aC6925786c0865c76c528C6666` | 进行中/2% | 4 | 1115 | 200/200 | 均为正数 |
| `0xC767435d71CffD97201b5993f668ffDFD7E16666` | 已发射/2% | 0 | 10000 | 200/200 | 内盘报价按预期回滚 |
| `0xdF7F7831650474ACaF3ae8fa36a4348D3Dc46666` | 已发射/无税 | 0 | 10000 | 0/0 | 内盘报价按预期回滚 |

四个进行中样本的 Handler USD X18 与相同区块的储备 spot × BNB/USD 计算结果完全一致，
偏差均为 `0 bps`。单批检测返回 `4,4,4,4,0,0`。前端可用一次批量池检测和一次批量
现价调用处理这组六个 token；选中某个进行中池后才按需读取交易详情和方向报价。
另外以四个进行中样本循环填充的 Handler 上限 `20` 项批次也通过池检测和现价验证。

推荐的 RPC 分层是：全局、周期性的“池识别 + 当前价”进入 Handler 批量方法；用户选中
单个池后的“池详情 + 当前方向金额报价 + 可选税率”复用现有 `AggregateReadPlan` / Multicall，
合并为一次 RPC。把金额相关报价再包进 Handler 不会比 Multicall 少一次 RPC，反而会扩大
接近 EIP-170 上限的 Handler，并增加 Cheese PoolManager 升级时的 ABI 耦合。

复现命令：

```bash
pnpm run validate:handler:bsc:cheese:candidate
```

脚本只使用主网 `eth_call` 和编译后 runtime 的 state override，不部署合约、不读取私钥、
不签名、不广播交易。

## FourMeme 交易详情复用边界

现有 `QuoteDetails` 已消费通用 `InternalQuoteDetails`，因此 Cheese 可以复用同一详情面板，
字段映射如下：

| 共享详情字段 | Cheese 数据 |
| --- | --- |
| `status` / `launchTime` | `pool.state` / `pool.listedAt` |
| `progressRate` | `bondingCurveProgressBps(fundManager) / 100` |
| `availableAmount` | `max(reserveBase - (initialBase - totalSellingBase), 0)` |
| `raisedAmount` | `max(reserveQuote - initialQuote, 0)` |
| `saleRaisedAmount` | `bondingCurveGraduationQuote(fundManager)` |
| `buyTaxBps` / `sellTaxBps` | token 可选的 `BUY_TAX_BPS()` / `SELL_TAX_BPS()`；读取失败按无可展示税率处理 |
| 最小接收 | 官方方向报价按当前有效滑点做 bigint 向下取整 |

首版建议只支持 Exact Input。买入通过 PoolManager 的 `buyBondingCurve`（达到毕业边界时按
官方语义选择 `buyBondingCurveAndGraduate`），卖出通过 `sellBondingCurve`；ERC-20 卖出
授权 spender 与交易 target 均是经过链级配置核验的 Cheese PoolManager。上述调用不能套用
FourMeme 的 Helper/Portal 地址或 calldata。

## 风险和上线门槛

- PoolManager runtime 是按 selector 路由的可升级分发器，`implementator()` 当前返回
  `0x86d57cCf70dE65903bC994b22432A475988aBF50`（无 runtime code）。因此上线前必须再次核验
  PoolManager runtime、关键 selector 行为和六个固定样本，不能只依赖历史 code hash。
  本次快照中池读取/报价 selector 指向
  `0x814dB1dB5e136f0C8db49C55caFa5EC0E70e624f`，买入/卖出 selector 指向
  `0x3545e59c04227Fe852FaC86BbE61215926EAD726`，两者均有非空 runtime。
- 当前生产 Handler `0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8` 不支持枚举值 4；
  未部署候选并原子切换地址、ABI、schema 前，前端不能启用 Cheese 模式。
- Handler spot 不进入 minOut、授权数量或 calldata；官方方向报价才是执行快照来源。
- 上线改动还需补齐 Cheese quote source/mode、池详情模型、Exact Input calldata、allowance
  registry、提交前重报价、Gas 预估、单测与浏览器回归。
- BSC 完成后，Robinhood 必须使用 chainId 4663 的独立 PoolManager 和真实样本重复同一门禁，
  不能复用 BSC 地址或把本次 BSC 结果视为 Robinhood 验收。
