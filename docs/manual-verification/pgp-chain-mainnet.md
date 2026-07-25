# PGP Chain 主网人工验收

更新时间：2026-07-25

状态：生产前端配置、只读门禁、TokenPocket Type-0 兼容修复及小额
Swap/Approve 写入已验证。完成剩余清单前，不得把 PGP 标记为最终生产可用。

## 固定上下文

- Chain ID：`860621`（`0xd21cd`）
- 交易类型：Type-0 legacy；注入钱包的 JSON-RPC 请求使用完整 legacy fee
  shape（`gasPrice` + `gas`）、`chainId=0xd21cd` 与 `type=0x0`；
  TokenPocket 额外携带仅含 legacy 费用的 `gasList` / `selectedGas`，防止确认页
  重新注入 Type-2 fee 字段；`supportsEip1559=false`
- Explorer：`https://pgp.elastos.io`
- Native：`PGA`，18 decimals
- WPGA：`0x1369a5f999618607bB0bb92892Ef69e2233F88f8`
- FIST：`0x800E5c441b84a3E809E2ec922BeEE9f32f954B11`
- BTCD：`0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B`
- RouteFi QuoteEngine：`0x432A4BA28D7330317423A7F6f908557b6cFFDF1b`
- RouteFi SwapExecutor / ERC-20 ApprovalSpender：
  `0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e`
- PGPSwap V2 Router / LP ApprovalSpender：
  `0x3F67bDFB5003723e70bf18C7F6239814a2437bA8`
- Handler：`0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`
- Handler 充值交易：
  `0x527fb937aa7604e23f1a9b2439ea5af7c1d836cc86354c01f4b53559377decd4`

## 已完成的只读证据

- [x] Handler 部署、creation/runtime、owner、非代理槽及依赖 codehash
  通过三个 RPC 与 Explorer 复核。
- [x] Handler 收到精确 `10 PGA`；真实余额买入、反向卖出、转账三阶段
  测税返回 `statusBits=7`、`failedStage=0`，调用前后余额不变。
- [x] 生产 Profile、Registry、三个 RPC、PGPSwap V2、Handler 与钱包
  `wallet_addEthereumChain` 参数已启用并通过 1622 项单元测试。
- [x] 生产构建与 Bundle 门禁通过；`evm-profile-pgp` 为独立 chunk，
  gzip 约 `0.93 KiB`。
- [x] PGP 未授权/已授权冷启动，以及与 BSC、Base、Ethereum、
  Arbitrum One、Solana 的双向热切链共 12 类场景，均按 Fast 4G +
  4× CPU 运行 3 次；无 forbidden resource、控制台错误、横向溢出或
  Core 后大 runtime burst。
- [x] Control Chrome 确认网络列表包含 PGP、默认币对为 PGA → FIST、
  PGA 使用 `/assets/chains/pga.webp`、风险与 K 线入口隐藏，并完成
  BSC → PGP 往返切链；浏览器控制台无 warning/error。
- [x] 隔离钱包环境的生产预览通过三个公共 RPC 获得 PGA → FIST
  实时报价、Handler 现价与税率，节点状态恢复正常。
- [x] Control Chrome 在当前 TokenPocket 连接态重新完成生产预览只读
  复核：`0.1 PGA` 获得 `0.088642485 FIST` 实时报价，余额正常显示，
  默认 Gas 档可用，节点恢复为 `h860621-newpgp`（约 `80ms`），交易按钮
  进入可提交状态；浏览器控制台无 warning/error。该项仅验证读取与交易
  就绪状态，未签名或广播交易。

## 每笔写入前的强制确认

每次只执行一笔。签名前由用户明确确认以下完整字段；任何字段变化都需要
重新确认：

```text
Chain ID: 860621
目标合约: <完整 checksum 地址>
操作: <Exact Input / Exact Output / Approve / Wrap / Unwrap / Add / Remove>
输入资产与数量: <symbol + 完整数值>
最小接收或最大支付: <symbol + 完整数值>
Slippage: <bps 与百分比>
Gas 上限: <整数>
交易类型: legacy Type-0（请求中不得出现 Type-2 fee 字段）
预估 Gas Price / 最大 Gas 成本: <完整数值>
收款地址: <完整 checksum 地址>
```

不得使用 Handler 的 `10 PGA` 测税余额进行人工交易，不得在本清单中记录
私钥、助记词、签名或 RPC 密钥。

## 真实钱包写入清单

- [x] 小额 PGA → FIST Exact Input；钱包确认页与签名结果均为 Type-0；
  请求在进入钱包前已补齐 `gasPrice` 与 120% buffer 的 `gas`，并且不包含
  EIP-1559 fee 字段或 `accessList`。
- [x] 小额 FIST → PGA Exact Input。
- [ ] 小额 PGA → FIST Exact Output。
- [ ] 小额 FIST → PGA Exact Output。
- [ ] 小额 PGA ↔ BTCD Exact Input。
- [x] FIST approve 的目标严格等于 RouteFi ApprovalSpender。
- [ ] BTCD approve 的目标严格等于 RouteFi ApprovalSpender。
- [ ] PGA → WPGA wrap。
- [ ] WPGA → PGA unwrap。
- [x] PGP 不查询或使用 EIP-5792 batch，Approve 与 Swap 始终逐笔按
  legacy 请求提交。
- [ ] PGPSwap V2 小额添加流动性。
- [ ] LP approve 的目标严格等于 PGPSwap V2 Router。
- [ ] PGPSwap V2 小额移除流动性。
- [ ] 用户拒签可恢复，且不会留下 pending action。
- [ ] 余额不足与 Gas 不足提示正确。
- [ ] Pair 未开始交易映射为本地化提示。
- [ ] 单 RPC 失败后可切换同链节点，跨供应商 fallback 正常。
- [ ] 全部节点不可用时不误导为业务成功。
- [ ] 确定性 revert 不跨节点重试。
- [ ] 每笔 receipt、余额变化、交易历史和 Explorer 链接一致。
- [ ] PGP ↔ BSC/Base/Ethereum/Arbitrum One/Solana 往返后，quote、
  allowance、Gas、pool、pending action、交易记录和缓存均无串链。

## 结果记录

| 项目 | 状态 | 交易 Hash / 证据 | 日期 | 备注 |
| --- | --- | --- | --- | --- |
| PGA → FIST Exact Input | 已通过 | `0x564f26d7b6abc58218a641bdf90241d20f6c069cc3d4b768f3e225b98335805c` | 2026-07-25 | `0.001 PGA`；receipt status=1；链上交易无 Type-2 字段 |
| FIST approve | 已通过 | `0x5dfd982b9f4c8f2c78692d507f3c6348e9a24060feab5f808f88bf63f0bbeb0b` | 2026-07-25 | spender 为 RouteFi SwapExecutor；receipt status=1 |
| FIST → PGA Exact Input | 已通过 | `0xa2683bc324ea50907f8e8091b60f5fb2ff80dcaed4f67daad042489e1c1df6f8` | 2026-07-25 | `0.000001 FIST`；receipt status=1；链上交易无 Type-2 字段 |
| PGA → FIST Exact Output | 待执行 |  |  |  |
| FIST → PGA Exact Output | 待执行 |  |  |  |
| PGA ↔ BTCD Exact Input | 待执行 |  |  |  |
| PGA ↔ WPGA | 待执行 |  |  |  |
| EIP-5792 batch | 已通过 | 单元测试与真实 Approve → Swap 分步提交 | 2026-07-25 | PGP 强制禁用 batch |
| PGPSwap V2 添加/移除 | 待执行 |  |  |  |

所有真实写入及异常场景完成后，再更新本文件、接入计划和
`docs/project-status.md`，将 PGP 标记为最终生产可用。
