# Robinhood 主网人工验收

更新时间：2026-08-07

状态：前端与真实 V4 只读验收通过，等待 Handler 正式充值记录和用户签名写入验收。

本记录对应 chain ID `4663`。仓库执行者只进行了本地生产构建、浏览器交互和
只读 RPC/`eth_call`，没有点击交易提交、调用钱包签名、广播交易、授权或发送资产。
钱包账户、签名和临时交易载荷不写入仓库。

## 已通过

### Handler 部署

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
- Handler 以固定 `0.0001 ETH` state override 样本完成真实 V4 买入、转账、卖出三阶段，
  `statusBits = 7`、`failedStage = 0`，调用前后链上余额不变。

Handler 当前余额为 `0.000300000173103631 ETH`。它来自交易
[`0xae7b431a7a53a23c5a6b85b8f58c44595722f9836770bfb8404eb7c90b71045d`](https://robinhoodchain.blockscout.com/tx/0xae7b431a7a53a23c5a6b85b8f58c44595722f9836770bfb8404eb7c90b71045d)
中 SwapExecutor 向 Handler 的内部原生币转账，不是 deployment JSON 已记录的直达 Handler、
空 calldata、精确 `0.0001 ETH` 充值，因此当前仍记为 `unrecorded-balance`，未通过 funded
门禁。不得在用户确认处理方式前重复充值。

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
  最小接收量，税率展示没有阻断报价；Handler 真实测税仍按下方 funded 门禁执行；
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
pnpm run lint
pnpm run test:unit
pnpm run build
pnpm run report:bundle
pnpm run test:e2e
```

本次单元测试结果为 `263 files / 1793 tests` 全部通过；Robinhood E2E 为
`1 test` 通过，完整 E2E 为 `33 tests` 全部通过。PoolKey 注册后又执行了不带 pending
参数的严格候选门禁，以及真实 Handler V4 price/security 验证，均通过。

首屏测量另对 Robinhood 未授权/已授权冷启动、BSC↔Robinhood 和
Solana↔Robinhood 六个 Fast 4G + 4× CPU 定向场景完成复测，全部满足必需资源、
forbidden resource、应用控制台错误、Core 后大 runtime 同窗启动和横向溢出门禁。

## 待用户配合

按以下顺序完成：

1. 用户确认上述 `unrecorded-balance` 是否作为正式充值处理；若继续采用既定严格策略，
   需由 immutable owner 发起一笔直达完整 Handler 地址、空 calldata、精确 `0.0001 ETH`
   的充值并返回交易哈希；
2. 仓库执行者将确认后的充值交易写入 deployment JSON，运行 funded 与 Handler 总体验证；
3. 用户自行签名完成 ETH/USDG 双向 Exact Input、双向 Exact Output，以及
   WETH/USDG 的 V2/V3 流动性生命周期，并返回交易哈希；
4. 完成异常路径、生产 ZIP、线上无缓存冒烟和回滚点记录。

## 未完成门禁

- [x] 当前 QuoteEngine 返回至少一个有效 `protocolType = 4` Route；
- [x] V4 SwapExecutor simulation 与 `eth_estimateGas` 通过；
- [x] 已部署 Handler 的真实 V4 independent-route 价格和固定 `0.0001 ETH` 测税通过；
- [ ] Handler 正式充值交易已记录并通过 funded 门禁；
- [ ] ETH/USDG 双向 Exact Input/Exact Output 真实交易 receipt；
- [ ] WETH/USDG V2/V3 流动性完整生命周期；
- [ ] 生产发布、线上冒烟和回滚包。
