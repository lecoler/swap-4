# FourMeme / Flap 内盘募集币与 BNB 直购实施计划

更新时间：2026-08-03

状态：代码、链上只读模拟与浏览器验收已完成，待真实钱包小额广播验收

## 目标

- FourMeme、Flap 的实际募集币只读取各自内盘合约，不再依赖前端静态募集币表。
- 实际募集币优先复用当前合并后的代币列表；列表不存在时读取 ERC-20
  `name/symbol/decimals`，只在当前页面会话加入选币列表，并显示“内盘”标签。
- 买入方向选择 BNB、实际募集币不是 BNB/WBNB 时，在协议自身明确支持的前提下，
  通过同一笔交易完成 `BNB -> 实际募集币 -> 内盘代币`。
- 原有募集币直买、卖出、原生 BNB/WBNB 等价处理、OpenFour、RouteFi、
  Native Wrap 和 V2 子母币模式保持不变。

## 已核验事实

### Flap

- 样本 `0xf2E5aF875a262b50eD7724F3da903689239F7777` 的
  `getTokenV7` 返回实际募集币
  `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436`（NVDAB），并返回
  `nativeToQuoteSwapEnabled=true`。
- Flap Portal 在该标志开启时，可直接以零地址作为
  `quoteExactInput/swapExactInput` 的输入币；交易同时携带等额 BNB
  `value`，由 Portal 内部完成 BNB 到募集币的兑换和内盘买入。
- 样本检查时已经迁移到 DEX，不能作为仍处于内盘阶段的真实写入样本；
  本次只使用其合约字段和只读模拟验证机制。

### FourMeme

- 样本 `0x982aa5aAF694B39CB50d40380CF1E67216E2FFfF` 的
  `_tokenInfos` 返回实际募集币 NVDAB。
- 官方 Helper3 提供 `calcTokenOut(quoteToken, amountEth)` 和 payable
  `buyWithEth(origin, token, to, funds, minAmount)`，继续作为普通非原生募集币的首选路线。
- Helper3 当前对 NVDAB 执行 `calcTokenOut` 返回 `Empty Path`，因此旧实现会把股票募集币
  错误判为不支持 BNB 购买。
- BSC 成功交易
  `0xa8c0e6c22d62ea5e815e3fc65013c41336637f7694193e62598d3139963b80de`
  证明 Swap Router `0x1de460f363AF910f51726DEf188F9004276Bf4bc` 能在同一笔交易中完成
  `BNB -> NVDAB -> FourMeme 内盘代币`。该 Router 是可升级代理；当前 implementation
  `0xAfcD245316B8E0910a1b01754286216b0d5566d5` 有非空 runtime，但没有公开验证源码，
  因此本项目只启用已通过链上成功样本和只读 `eth_call` 验证的窄能力。
- 对样本使用 Router 的 `buyMemeToken2`、小写路线标识 `v3`、Pancake V3 Factory
  `0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865` 和最终内盘最小接收量进行只读模拟已成功；
  大写 `V3` 会明确回滚，不能做大小写猜测。
- 股票路线由现有 RouteFi QuoteEngine 发现，但只接受单腿、单池的 Pancake V3
  `WBNB -> 实际募集币`。NVDAB 当前返回直连池
  `0xdEbed59510885E29CE1D3DA0e5412d49D21f0354`，池上读取的 factory、token0/token1、
  fee 与 RouteFi 结果一致。报价先扣除 Router 的 1% 输入费，再用募集币输出调用
  Helper3 `tryBuy`，成交的最终 `amountOutMinimum` 继续保护内盘代币输出。
- 同一样本的只读 Gas 估算约为 655,886，因此 FourMeme 原生 `MAX` 的模式级预留从
  600,000 调整为 800,000 gas；最终提交仍以当前交易的 `eth_estimateGas` 和既有 120%
  buffer 为准。

参考：

- [FourMeme Protocol Integration](https://four-meme.gitbook.io/four.meme/brand/protocol-integration)
- [Flap Inspect a Token](https://docs.flap.sh/flap/developers/inspect-a-token)
- [Flap Trade Tokens](https://docs.flap.sh/flap/developers/wallet-and-terminal-and-bot-developers/trade-tokens)

## 行为矩阵

| 协议与方向 | 用户选择 | 合约实际募集币 | 行为 |
| --- | --- | --- | --- |
| FourMeme 买入 | 实际募集币 | 任意 ERC-20 | 保持 TokenManager 直买 |
| FourMeme 买入 | BNB | BNB/WBNB | 保持 TokenManager 原生买入 |
| FourMeme 买入 | BNB | 非原生 ERC-20 | 优先 Helper3；无路径时仅接受严格核验的单池 Pancake V3 股票路线并调用 `buyMemeToken2`；两者均失败才停止 |
| FourMeme 卖出 | 内盘代币 | 实际募集币 | 保持 TokenManager 直卖，不做反向 BNB 桥接 |
| Flap 买入 | 实际募集币 | 任意 ERC-20 | 保持 Portal 直买 |
| Flap 买入 | BNB | BNB/WBNB | 保持 Portal 原生买入 |
| Flap 买入 | BNB | 非原生 ERC-20 | 仅 `nativeToQuoteSwapEnabled=true` 时使用 Portal 原生输入 |
| Flap 卖出 | 内盘代币 | 实际募集币 | 保持 Portal 直卖，不做反向 BNB 桥接 |

FourMeme BNB 桥接和 Flap 全部交易继续只支持 Exact Input；FourMeme
原有直买/直卖的 Exact Output 行为不因本次改动扩大。

## 实施步骤

1. 删除 FourMeme/Flap 静态募集币解析及其运行时依赖，以合约返回地址作为唯一事实源。
2. 增加严格的内盘募集币 metadata 解析和页面会话合并逻辑：
   - 当前代币列表同地址项优先；
   - 未知 ERC-20 必须成功读取非空 symbol 和 `0..255` 整数 decimals；
   - 动态项标记“内盘”，不写入自定义代币存储；
   - 远程/正式列表后来出现同地址时，由正式列表覆盖动态项并移除临时标签。
3. 在内盘初始化状态中记录实际募集币和执行方式；Flap 同时记录
   `nativeToQuoteSwapEnabled` 的决策结果。
4. FourMeme BNB 桥接使用分层只读报价：
   - 第一段读取 `_tokenInfos` 和 Helper3 `calcTokenOut`；
   - Helper3 无路径时，以扣除 1% Router 输入费后的 BNB 金额，通过 RouteFi direct
     `eth_call + batch:false` 发现 `WBNB -> 实际募集币`；只接受单腿、单池 Pancake V3，
     并读取池合约核验 factory、token0/token1 与 fee；
   - 第二段以募集币输出调用 Helper3 `tryBuy`；
   - Helper3 路线成交仍调用 `buyWithEth`；股票路线成交调用固定 Router
     `buyMemeToken2("v3", ...)`，接收人固定为当前钱包，BNB `value` 与完整输入一致，
     最终内盘代币最小接收量受滑点保护，且不产生 ERC-20 授权。
5. Flap BNB 桥接把报价和交易输入币设为零地址，交易携带 BNB `value`；
   未开启桥接标志时继续自动切换到实际募集币。
6. 同步聚合刷新路径与旧报价源，避免预览刷新、提交前重建走出不同执行方式。
7. 增加 ABI、模式计划、池识别、报价、交易构造、动态代币合并和选择器标签测试。
8. 执行定向测试、全量单测、TypeScript、lint、i18n、生产构建和浏览器回归；
   真实钱包小额广播仍留给人工验收。

## 实施与验证结果

- 已删除 FourMeme / Flap 静态募集币表；池识别、初始化、报价刷新和旧报价源均以
  `_tokenInfos` / `getTokenV7` 返回值为准。
- 已实现当前合并代币列表优先、未知募集币严格读取 ERC-20 metadata、页面会话注册及
  “内盘”标签；远程或自定义正式项同地址时继续由正式项覆盖。
- 已实现 FourMeme Helper3 `native-buy` 和 Flap Portal `native-buy` 的独立报价与交易
  构造，原生支付不读取 allowance、不生成 approve；FourMeme Helper3 无路径时已补充
  严格单池 Pancake V3 股票募集币回退，聚合刷新与旧报价源使用同一决策和交易快照。
- 自动化最终通过 259 个测试文件、1,738 项单元测试，以及 TypeScript、lint、i18n、
  静态资源、CSS 兼容、生产构建、内部 RPC 泄漏和严格首屏运行时门禁。
- Control Chrome 已在本地连接钱包页面验证 FourMeme 样本
  `0x982aa5aAF694B39CB50d40380CF1E67216E2FFfF`：输入 `0.001 BNB` 后仍保持 BNB，
  成功展示约 `147,527.496033401 POP`、5% 滑点下约 `140,151.121231 POP` 最小接收，
  路径明确显示 `BNB -> Pancake V3 -> NVDAB -> FourMeme -> POP`，交易按钮可用。
  Flap 原有 Portal 路线未改动；其零地址 BNB 报价与交易参数继续由既有测试覆盖。
- 本次未签名、未广播任何交易；真实钱包小额买入仍是唯一未完成验收项。
  人工步骤见
  [`../manual-verification/fourmeme-flap-native-buy.md`](../manual-verification/fourmeme-flap-native-buy.md)。

## 安全与回滚

- 所有地址按链和大小写无关 identity 比较；交易目标只取链级已配置的
  FourMeme Helper3 / TokenManager / 股票桥接 Router 和 Flap Portal。
- BNB 桥接不复用募集币额度，不生成 approve；ERC-20 直买/卖继续沿用原 allowance
  快照和 spender。
- 实际募集币地址、Flap 桥接标志或 FourMeme 换币路径任一读取失败时均 fail closed；
  股票路线不得接受多腿、多池、非 Pancake V3 factory、池 token/fee 不一致或 RouteFi
  自身收费的结果。
- 回滚只需关闭新的 `native-buy` 执行分支；合约募集币解析和动态代币展示仍应保留，
  不恢复静态募集币表。
