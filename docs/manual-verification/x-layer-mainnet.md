# X Layer 主网人工验收

更新时间：2026-07-25

状态：Handler 部署、充值、双 RPC 真实余额测税、生产 Profile、全量自动化、
首屏矩阵和 Chrome 验收已完成，X Layer 网络入口已开放；用户保留真实钱包
写入验收自行后续执行。

## 固定上下文

- Chain ID：`196`（`0xc4`）
- Explorer：`https://web3.okx.com/zh-hans/explorer/x-layer/evm`
- Native：`OKB`，18 decimals
- WOKB：`0xe538905cf8410324e03A5A23C1c177a474D59b2b`
- USDC：`0x74b7F16337b8972027F6196A17a631aC6dE26d22`
- WETH：`0x5A77f1443D16ee5761d310e38b62f77f726bC71c`
- RouteFi QuoteEngine：`0x63b97Dd0166818ca02105D61700D006d6dA64279`
- RouteFi SwapExecutor / ERC-20 ApprovalSpender：
  `0xADf8b491D43E0Fce4596927427c51d263D4B61cb`
- Handler：`0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`
- Handler 部署交易：
  `0xd5e850da1a909197a577f2fac528f73fcb5cfddb5f6f54077e87fa0e8e1d3e40`
- Handler 充值交易：
  `0xb646bdc216700921d1b49adab133090a96f84cb96b1cfba1da633e541799b05f`
- Uniswap V2 Router：`0x182a927119D56008d921126764bF884221b10f59`
- PotatoSwap V2 Router：`0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629`
- DYORSwap V2 Router：`0x7cCc1e278aCA552a1280af2fd44920C645caad35`
- XLS V2 Router：`0x8c3ceaBeBc63294704Eca5E6Db025C7495A3Fac1`
- OKIE V2 Router：`0x5B378bF43f63D6Bd1623D28d984549240EB7422e`

QuickSwap Algebra V3 只属于 RouteFi Swap 路径，不提供流动性管理，不应
出现在流动性 DEX 列表。

## 已完成的只读证据

- [x] Handler 部署 receipt、creation/runtime、owner、非代理槽及
  Chain ID 通过用户 Ankr endpoint、X Layer 官方 RPC 与 Explorer 复核。
- [x] Handler 收到 owner 发出的精确 `0.001 OKB` 空 calldata 转账；
  当前余额精确为 `0.001 OKB`。
- [x] 两个 RPC 使用真实余额执行买入、反向卖出、转账三阶段测税，
  均返回 `statusBits=7`、`failedStage=0`，调用前后余额不变。
- [x] Handler、Token、Gas、RouteFi 与五个 V2 Profile 保持在独立
  X Layer 目录，Chain ID `196` 已原子进入生产 descriptor、四个 RPC、
  Registration、Registry 与网络入口。
- [x] 244 个单元测试文件/1,615 项单元测试、32 项 Chromium E2E、生产
  构建、Bundle、严格首屏边界和 52 类性能场景通过；X Layer 对应 12 类
  冷启动/双向热切链场景无 forbidden resource、应用控制台错误、横向
  溢出或大 runtime burst。
- [x] Control Chrome 已确认网络入口、默认 `OKB → USDC`、本地图标、
  RPC 节点状态及 Uniswap/PotatoSwap/DYORSwap/XLS/OKIE 五个 V2 入口。

## 每笔写入前的强制确认

每次只执行一笔。签名前由用户明确确认以下完整字段；任何字段变化都需要
重新确认：

```text
Chain ID: 196
目标合约: <完整 checksum 地址>
操作: <Exact Input / Exact Output / Approve / Wrap / Unwrap / Add / Remove>
输入资产与数量: <symbol + 完整数值>
最小接收或最大支付: <symbol + 完整数值>
Slippage: <bps 与百分比>
Gas 上限: <整数>
预估 Gas Price / 最大 Gas 成本: <完整数值>
收款地址: <完整 checksum 地址>
```

不得使用 Handler 的 `0.001 OKB` 测税余额进行人工交易，不得在本清单中
记录私钥、助记词、签名或私有 RPC URL。

## 真实钱包写入清单

- [ ] 小额 OKB → USDC Exact Input。
- [ ] 小额 USDC → OKB Exact Input。
- [ ] 小额 OKB → USDC Exact Output。
- [ ] 小额 USDC → OKB Exact Output。
- [ ] USDC approve 目标严格等于 RouteFi ApprovalSpender。
- [ ] OKB → WOKB wrap。
- [ ] WOKB → OKB unwrap。
- [ ] 支持钱包的 EIP-5792 batch；不支持钱包时确认普通提交回退。
- [ ] Uniswap V2 小额添加与移除流动性。
- [ ] PotatoSwap V2 小额添加与移除流动性。
- [ ] DYORSwap V2 小额添加与移除流动性。
- [ ] XLS V2 小额添加与移除流动性。
- [ ] OKIE V2 小额添加与移除流动性。
- [ ] 每种 LP approve 的目标严格等于对应 V2 Router。
- [ ] 流动性页面不显示 QuickSwap Algebra V3。
- [ ] 用户拒签可恢复，且不会留下 pending action。
- [ ] 余额不足、Gas 不足与固定 Gas 低于 base fee 时提示正确。
- [ ] 单 RPC 失败后可切换同链节点，跨供应商 fallback 正常。
- [ ] 全部节点不可用时不误导为业务成功。
- [ ] 确定性 revert 不跨节点重试。
- [ ] 每笔 receipt、余额变化、交易历史和 Explorer 链接一致。
- [ ] X Layer ↔ BSC/Base/Ethereum/Arbitrum One/PGP/Solana 往返后，
  quote、allowance、Gas、pool、position、pending action、交易记录和
  缓存均无串链。

## 结果记录

| 项目 | 状态 | 交易 Hash / 证据 | 日期 | 备注 |
| --- | --- | --- | --- | --- |
| OKB → USDC Exact Input | 待执行 |  |  |  |
| USDC → OKB Exact Input | 待执行 |  |  |  |
| OKB → USDC Exact Output | 待执行 |  |  |  |
| USDC → OKB Exact Output | 待执行 |  |  |  |
| OKB ↔ WOKB | 待执行 |  |  |  |
| EIP-5792 batch | 待执行 |  |  |  |
| 五个 V2 添加/移除 | 待执行 |  |  |  |

用户完成真实写入及异常场景后，再补充本文件的交易 Hash 和结果记录；
前端生产接入状态已同步到接入计划与 `docs/project-status.md`。
