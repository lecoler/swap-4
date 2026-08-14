# Robinhood 主网人工验收

更新时间：2026-08-08

状态：仓库接入实现已完成；价格 V2 Handler 已部署、固定充值并切换前端，真实 V4、极小
价格和 funded 只读验收通过。旧 V1 Handler 主币已提取并回读为零；真实签名 Swap/Liquidity
与生产发布继续作为独立外部验收项记录。

本记录对应 chain ID `4663`。仓库执行者只进行了本地生产构建、浏览器交互和
只读 RPC/`eth_call`，没有点击交易提交、调用钱包签名、广播交易、授权或发送资产。
钱包账户、签名和临时交易载荷不写入仓库。

## 已通过

### 价格 V2 迁移

- 当前 Handler：[`0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1`](https://robinhoodchain.blockscout.com/address/0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1)；
- 部署交易：[`0x8c5343f6…b69b2`](https://robinhoodchain.blockscout.com/tx/0x8c5343f6d51b02ffc71092db8afdf4865663662f4ed2e62db5e1ef1addeb69b2)，区块 `34385235`；
- 固定充值交易：[`0x5c6f9b74…323c`](https://robinhoodchain.blockscout.com/tx/0x5c6f9b74f4dbc1b323e9e4105ea25c769f621623cf7f9dab594b18588f16323c)，区块 `34390558`，空 calldata 直接到账 `100000000000000 wei`（`0.0001 ETH`）；
- receipt、chain ID、owner、creation/runtime 指纹与 EIP-1967 空代理槽均通过回读；真实余额
  funded 门禁完成 V2/V3 routed tax 与 V4 independent tax，调用前后余额保持不变；
- 前端 Profile 使用 `robinhood-handler-v2-scientific-price` 与 `usd-scientific-v2`，调用
  `getTokenPricesV2`。零精度 Monkey `0x8156EDd920Be55E364B49Cb95d2b3327d16bEF60`
  返回 `OK`、`POOL_SPOT` 与非零科学计数价格，不再被旧 X18 返回格式截断为零；
- 前端切换 commit：`1c92a751b84766e8414c0a1857f556ccf557a638`；
- 旧 V1 Handler、部署与余额证据保留在迁移快照；主币已于 2026-08-13 通过交易
  `0x94834b1e88f71fdf5a3fccfa5e3014ad3789743889a32f66d8f6b53488cedb7b` 提取并回读为零。

本次 V2 切换重新执行 `validate:handler:robinhood:price`、
`validate:handler:robinhood:funded`、`pnpm run check` 与完整 E2E：`269 files / 1936 tests`
及 `47 E2E tests` 全部通过。链上同区块批量读取 ETH、WETH、Monkey、V2/V3/V4 样本和
USDG，7 项均返回 `OK` 与正 mantissa；调用前后 V2 Handler 余额都为
`100000000000000 wei`。独立候选脚本的本轮复跑仅因已配置 WSS 节点
`s4663-913c` 握手失败而未完成；该节点问题没有改变官方 HTTP 上的部署、价格、真实余额
测税或前端构建结论，后续单独复核。

### V1 历史 Handler 部署

- Handler：`0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`
- 部署交易：
  [`0x6b8c2d26…27a5`](https://robinhoodchain.blockscout.com/tx/0x6b8c2d26afaca0aaae1eb8d7beacebd15a465c2c60fd5c0756739bebdcbc27a5)
- receipt、creation input、runtime、immutable owner 和部署时零 value 已由两个独立 HTTP
  RPC 验证一致；详见
  [`../audits/robinhood-handler-predeploy-audit.md`](../audits/robinhood-handler-predeploy-audit.md)。

### V4 PoolKey 与 Handler 只读联调

- 用户已确认 LEVCAT `0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc` 的 V4 PoolKey
  注册完成；
- 严格候选门禁取得实际 `[1, 4]` V3+V4 Route，SwapExecutor simulation 通过，两个 HTTP
  endpoint 的 Gas 估算分别为 `1,301,482` 与 `1,301,419`；
- Handler 市价返回 `status = OK`、`source = POOL_SPOT`、正数价格；
- Handler 先以固定 `0.0001 ETH` state override 样本完成真实 V4 买入、转账、卖出三阶段；
  正式充值记录确认后又使用真实余额复核，`statusBits = 7`、`failedStage = 0`，调用前后
  链上余额不变。

用户已确认交易
[`0xae7b431a7a53a23c5a6b85b8f58c44595722f9836770bfb8404eb7c90b71045d`](https://robinhoodchain.blockscout.com/tx/0xae7b431a7a53a23c5a6b85b8f58c44595722f9836770bfb8404eb7c90b71045d)
是对 Handler `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17` 的正式 `0.0003 ETH`
充值。外层由 `0x489988D19a52A5a2f450F057F4ADEc9028a70edA` 调用 SwapExecutor
`swapExactOutputWithRoute`，requested output 与 recipient 均已从 calldata 解码核对；调用
轨迹显示 SwapExecutor 唯一成功内部转入 `300000173103631 wei`。当前余额为
`0.000300000173103631 ETH`，deployment JSON 已记录该证据，funded 门禁通过。

### 本地生产构建与 Chrome

使用本地 `dist` 生产预览并通过 Control Chrome 检查：

- 网络选择器显示 `Robinhood / Chain ID 4663`，Header 只显示 `Robinhood`；
- 切链后默认币对为 `ETH → USDG`；
- 常用代币及顺序为 `ETH → WETH → USDG`，WETH/USDG 地址与配置一致；
- WSS 节点 `s4663-913c` 可用，页面成功读取原生币及 ERC-20 余额；
- 交易设置在实时默认 Gas 之外显示“中 `0.05 GWEI`、快 `0.1 GWEI`、即时
  `0.3 GWEI`”三个固定档位；本次验收时三个固定档均高于最新区块基础费并可用，
  低于基础费时由设置层禁用；
- Exact Input 输入 `0.0001 ETH` 后得到有效 USDG 报价、Uniswap V3 Route、
  最小接收量，税率展示没有阻断报价；Handler 真实余额测税已通过 funded 门禁；
- Exact Output 输入 `0.1 USDG` 后得到有效 ETH 最大支付量和 Uniswap V3 Route；
- V4 PoolKey 注册后，以 `0.0001 ETH` → LEVCAT
  `0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc` 得到约 `171.147089129 LEVCAT` 的有效
  报价；页面显示 `WETH → Uniswap V4 → USDG → Uniswap V4 → LEVCAT`，交易按钮可用，
  价格影响约 `-4.18%`，买/卖/转账税均显示 `0%`；
- 上述报价均为只读验证，没有点击“交易”；
- Liquidity 页面同时显示 Uniswap V2/V3；V3 费率顺序为
  `0.01% / 0.05% / 0.3% / 1%`，默认选中 `0.01%`；
- 浏览器控制台没有应用错误。

报价金额、汇率、节点延迟和余额只用于证明当次页面链路可用，不作为长期固定断言。

## 自动化证据

以下门禁已通过：

```powershell
pnpm run validate:robinhood:candidate
pnpm run validate:handler:robinhood:security
pnpm run validate:handler:robinhood:price
pnpm run validate:handler:robinhood:funded
pnpm run lint
pnpm run test:unit
pnpm run build
pnpm run report:bundle
pnpm run test:e2e
```

本次单元测试结果为 `263 files / 1799 tests` 全部通过；Robinhood E2E 为
`1 test` 通过，完整 E2E 为 `33 tests` 全部通过。PoolKey 注册后又执行了不带 pending
参数的严格候选门禁，以及真实 Handler V4 price/security/funded 验证，均通过。

2026-08-08 收敛完成计划时再次执行 `pnpm run check:full`：`264 files / 1835 tests`
与完整 E2E `36 tests` 全部通过；本次仅更新文档状态，没有发起钱包签名或链上写入。

首屏测量另对 Robinhood 未授权/已授权冷启动、BSC↔Robinhood 和
Solana↔Robinhood 六个 Fast 4G + 4× CPU 定向场景完成复测，全部满足必需资源、
forbidden resource、应用控制台错误、Core 后大 runtime 同窗启动和横向溢出门禁。

## 独立发布验收

以下项目不阻塞 Robinhood 仓库接入实现的完成结论，但在取得证据前不得据此宣称当前
线上生产部署已经完成验收：

按以下顺序完成：

1. 用户自行签名完成 ETH/USDG 双向 Exact Input、双向 Exact Output，以及
   WETH/USDG 的 V2/V3 流动性生命周期，并返回交易哈希；
2. 完成异常路径、生产 ZIP、线上无缓存冒烟和回滚点记录。

## 门禁清单

- [x] 当前 QuoteEngine 返回至少一个有效 `protocolType = 4` Route；
- [x] V4 SwapExecutor simulation 与 `eth_estimateGas` 通过；
- [x] 已部署 Handler 的真实 V4 independent-route 价格和固定 `0.0001 ETH` 测税通过；
- [x] Handler `0.0003 ETH` RouteFi Exact Output 充值已记录，外层交易、内部转账、余额及
      真实余额 V2/V3/V4 测税通过 funded 门禁；
- [ ] ETH/USDG 双向 Exact Input/Exact Output 真实交易 receipt；
- [ ] WETH/USDG V2/V3 流动性完整生命周期；
- [ ] 生产发布、线上冒烟和回滚包。
