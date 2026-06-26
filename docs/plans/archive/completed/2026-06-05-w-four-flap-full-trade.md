# W Four/Flap 内盘完整交易接入计划

更新时间：2026-06-26

**Status:** 已完成。FourMeme / OpenFour / Flap 内盘核心报价、募集币校正、交易提交、授权、交易明细与基础回归已落地；真实样本边界由用户遇到具体案例后再自行补充，不纳入当前待办计划。

> 2026-06-25 当前口径：早期“前端读取 token `owner()` 判断 FourMeme / Flap”的方案已被 `contracts/Handler.sol` 的 `detectTokenPoolTypes` 取代。前端 token metadata 不再读取或缓存 `ownerAddress`；本计划中涉及 owner 本地检测的段落仅作为历史背景保留，不再作为后续执行依据。

## 目标

在现有 `QuoteSource` 已支持 FourMeme / Flap 前端 exactIn 询价的基础上，继续补齐内盘交易提交能力，让 Four/Flap 命中后不再显示“暂无报价/交易提交待接入”，而是可以完成授权、滑点保护、交易提交和交易记录。

## 当前状态

| 能力 | 当前状态 |
| --- | --- |
| FourMeme exactIn 询价 | 已接入前端合约读取 |
| Flap exactIn 询价 | 已接入前端合约读取 |
| RouteFi 普通兑换交易 | 旧 RouteFi Java API 提交已完成但已弃用；最新普通兑换迁移另见 `docs/routefi-onchain-integration.md` |
| Four/Flap 交易提交 | 已接入核心提交路径 |
| Four/Flap 授权判断 | 已接入 ERC20 allowance 与授权流程 |
| Four/Flap 滑点保护 | 已接入交易构造阶段的最小接收/最大支付保护 |
| Four/Flap 交易记录 | 已接入本地交易历史 |
| Four/Flap 内盘检测增强 | 池子类型已由 Handler `detectTokenPoolTypes` 接管；前端保留募集币候选过滤和募集币自动校正 |
| Four/Flap 交易明细展示 | 已接入内盘专属字段、DEX 图标和三语文案 |
| Four/Flap exactOut | FourMeme 已支持；Flap 明确不支持 exactOut，页面下方接收输入框只读 |

## 已确认约束与测试样本

- Four/Flap 第一阶段只支持 BSC，不做其它链。
- Four/Flap 合约版本、ABI、函数参数确认与 MuskSwap 一致，可按 MuskSwap 源码迁移后适配 W 的 viem 架构。
- FourMeme 真实测试代币：`0x10e99a830a5f763a3fa16c27569ac86809964444`。
- Flap 真实测试代币：`0x4a7cae6e093e330881d8370bb370af8757fc7777`。
- 真实测试验收只要求构造交易并拉起钱包确认页，不要求实际签名广播成交。
- 后端不会返回 Four/Flap owner 或内盘类型；当前项目已改为通过 Handler `detectTokenPoolTypes` 统一判断池子类型，不再由前端读取候选主币 `owner()`。
- 前端自己的代币元数据只保存 `symbol/name/decimals/logo` 等展示字段，不再保存 `ownerAddress`。
- 内盘不可交易按钮文案参考 MuskSwap：
  - 进度已满或已发射：`Launched` / `已发射` / `已發射`。
  - 状态不可交易：`Trading unavailable` / `暂不可交易` / `暫不可交易`。
- Four/Flap 均有固定募集币种列表，必须参考 MuskSwap 的配置方式维护，不允许通过旧 RouteFi Java 后端兜底推断。
- 命中 Four/Flap 后，必须参考 MuskSwap 自动把另一边代币切换为链上返回的募集币种：
  - 主币在上方时，下方自动切到 `raisedAddress`。
  - 主币在下方时，上方自动切到 `raisedAddress`。
  - 已经是正确募集币种时不重复切换，避免循环触发。
- FourMeme 支持输入下方金额交易，即 exactOut；Flap 不支持输入下方金额交易，只支持 exactIn。

## 设计原则

- Four/Flap 内盘报价和交易都不走旧 RouteFi Java API，也不回退到普通兑换 RouteFi Onchain 路径。
- 命中内盘后不能回退到 RouteFi final quote。
- 内盘 ABI、提交逻辑、池配置继续懒加载，避免进入首屏主包。
- 交易按钮状态复用现有 submit-state 思路，但必须区分 `routefi`、`fourmeme`、`flap`。
- FourMeme 支持 exactIn/exactOut；Flap 只支持 exactIn，页面层禁止通过下方接收输入框触发 exactOut。
- 第一阶段 Four/Flap 只在 BSC 启用；其它链直接跳过内盘 detector，继续走普通兑换 RouteFi source；该 source 后续按 Onchain CA 方案实现。
- 风险检测仍只展示，不拦截、不二次确认。
- Four/Flap 检测逻辑参考 MuskSwap，但要收敛为独立 detector，页面层不直接判断池类型。
- 交易明细需要按 MuskSwap 的信息结构展示：普通 RouteFi 保持现有价格、滑点、费用、兑换路径；Four/Flap 命中时补充内盘专属字段，不能只显示通用明细。

## 一、补齐 Four/Flap 内盘检测

参考来源：

- `D:/items/.tmp/musk-swap3.0/apps/web/src/views/Swap/V3Swap/hooks/usePoolType.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/views/Swap/V3Swap/hooks/useAllTypeBestTrade.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/hooks/useFourV2Trade.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/hooks/useFlapTrade.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/config/index.ts` 中的 `FOUR_MEME_RAISED_TOKEN` 和 `FLAP_RAISED_TOKEN`

MuskSwap 逻辑要点：

- 先通过 pool type 能力对 `tokenA -> tokenB` 和 `tokenB -> tokenA` 做双向检测。
- MuskSwap 旧逻辑命中 `isInternalPool` 时，会优先使用内部池类型，类型值包括 `FourV2` 和 `Flap`；W 当前不再保留该字段，统一以 Handler kind 为准。
- 未命中内盘时，再按普通 AMM 池或默认池处理。
- FourMeme 命中后，还会读取 `_tokenInfos`，并通过 `type !== 65536n` 判断是否真实 FourMeme。
- Flap 命中后，还会读取 `getTokenV7`，获取 `quoteTokenAddress / reserve / taxRate / status` 等信息。
- Four/Flap 都通过固定募集币种列表判断交易方向；募集币种列表来自 `FOUR_MEME_RAISED_TOKEN` / `FLAP_RAISED_TOKEN`。
- 判断 Four/Flap 主币时，MuskSwap 会读取候选主币合约 `owner()`：
  - FourMeme owner：`0x5c952063c7fc8610ffdb798152d69f0b9550762b`。
  - Flap owner：`0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0`。
  - 募集币种本身不参与 owner 判断，避免把 BNB/WBNB/USDT 等误判成内盘主币。

MuskSwap 募集币种列表：

- FourMeme：`BNB`、`WBNB`、`USDT`、`CAKE`、`WHY`、`LisUSD`、`Thena`、`SHELL`、`USD1`、`ASTER`。
- Flap：`BNB`、`WBNB`、`ASTER`、`LisUSD`、`USDT`、`U`、`USD1`、`币安人生`、`KGST`。

W 实施任务：

- 新增或增强 `src/quotes/internal` 下的 detector：
  - 输入：`chainId`、`tokenIn`、`tokenOut`、内置常用代币、已导入代币、后端 token list。
  - 输出：`InternalPoolDetection`，包含 `kind: 'fourmeme' | 'flap' | 'openfour'`、`mainToken`、`raisedToken`、`isSell`、`source`。
- 引入 pool type 双向检测：
  - `chainId !== 56` 时不启用 Four/Flap detector。
  - 先检测 `tokenIn -> tokenOut`。
  - 再检测 `tokenOut -> tokenIn`。
  - 任一方向标记为 internal pool 时，锁定内盘 source。
- 引入 Handler 池子类型检测：
  - 先用固定募集币种列表做轻量候选过滤，只有交易对一边是 Four/Flap 募集币种时才继续。
  - 将当前交易对 token 批量传给 Handler `detectTokenPoolTypes`，由合约内部处理 FourMeme / Flap owner 和 OpenFour `tokens()` / `tokenPhase()` 检测。
  - Handler 命中 FourMeme / Flap / OpenFour 后，才选择对应内盘 source。
  - Handler 检测结果必须短时缓存，避免输入金额和询价轮询反复读取。
  - 导入代币和路径未知代币只读取 ERC20 `name/symbol/decimals`，不再读取或缓存 owner。
  - Handler 检测逻辑必须动态加载，不进入首屏主包。
- 新增 BSC-only 内盘募集币种配置：
  - `FOURMEME_RAISED_TOKENS_BSC`。
  - `FLAP_RAISED_TOKENS_BSC`。
  - 地址和值参考 MuskSwap `FOUR_MEME_RAISED_TOKEN` / `FLAP_RAISED_TOKEN`。
  - 原生 BNB 用项目现有 native token 表达方式统一处理，不直接把字符串 `BNB` 混进链上地址逻辑。
- FourMeme 二次确认：
  - 读取 `_tokenInfos(token)`。
  - 判断 `type !== 65536n`。
  - 读取 `raisedAddress/status/price/progress` 等字段，缓存到内盘上下文。
  - 读取到 `raisedAddress` 后，如果另一边代币不是该募集币种，自动替换对应输入框代币，并清空旧报价。
- Flap 二次确认：
  - 读取 `getTokenV7(token)`。
  - 判断 `quoteTokenAddress/reserve/status` 是否有效。
  - 读取 `taxRate/progress/price` 等字段，缓存到内盘上下文。
  - 读取到 `quoteTokenAddress` 后，如果另一边代币不是该募集币种，自动替换对应输入框代币，并清空旧报价。
- 检测结果缓存：
  - 以 `chainId + tokenIn + tokenOut` 为 key。
  - 短 TTL，避免每次输入金额都重复查池类型。
  - token 切换或网络切换时清理相关检测状态。
- 命中内盘后：
  - `QuoteSourceRegistry` 只启用对应 `fourmeme` 或 `flap` source。
  - 不请求旧 RouteFi Java 后端询价。
  - 不使用 RouteFi 作为兜底。
- 未命中内盘时：
  - 继续走普通兑换 RouteFi source；该 source 后续按 `docs/routefi-onchain-integration.md` 迁移到 `QuoteEngine` static call。

验收：

- FourMeme 代币对能稳定识别为 `fourmeme`。
- Flap 代币对能稳定识别为 `flap`。
- 普通 AMM 交易对不会误判为内盘。
- 非 BSC 网络不会启用 Four/Flap detector。
- 募集币种本身不会被误判成内盘主币。
- 内盘命中后不请求旧 API `/v1/swap-preview` 和 `/v1/signed-multihop-quote`。
- 检测 ABI、池类型读取和二次确认逻辑懒加载，不进入首屏主包。

## 二、补齐内盘交易类型

新增统一内盘交易描述：

```ts
export interface InternalTradeTxPlan {
  sourceId: 'fourmeme' | 'flap';
  approval?: {
    token: `0x${string}`;
    spender: `0x${string}`;
    amount: bigint;
  };
  swap: {
    to: `0x${string}`;
    data: `0x${string}`;
    value: bigint;
  };
  minOutputAmount: bigint;
  routeLabel: string;
}
```

验收：

- FourMeme 和 Flap exactIn 都能输出同一结构。
- FourMeme exactOut 能反算最大支付数量并输出同一结构。
- Flap exactOut 不输出交易结构，UI 不允许通过下方输入发起 Flap 交易。
- 页面层不直接拼 ABI calldata。
- 交易记录可以从该结构拿到 source、route 和 tx hash。

## 三、授权判断

任务：

- 对 ERC20 输入代币读取 allowance。
- 原生币输入不需要授权。
- FourMeme / Flap 分别使用各自 spender。
- 复用现有 viem public client 和 wallet client 能力。

验收：

- allowance 足够时直接交易。
- allowance 不足时显示授权相关按钮。
- EIP-5792 支持的钱包可继续尝试批量授权 + 交易。
- 不支持 EIP-5792 的钱包拆成授权按钮和确认交易按钮。

## 四、FourMeme 交易提交

参考来源：

- `D:/items/.tmp/musk-swap3.0/apps/web/src/hooks/useFourV2Trade.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/config/abi/FourMeme.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/config/abi/FourMemeHelper.ts`

任务：

- 根据 FourMeme 报价结果生成买入/卖出 calldata。
- FourMeme 合约版本、ABI 和函数参数按 MuskSwap 一致处理，迁移时以 `useFourV2Confirm` 为准。
- 使用内盘检测阶段得到的 `raisedAddress / isSell / status`，避免交易阶段重复判断方向。
- 使用当前滑点上限计算 `minOutputAmount`。
- 处理原生币 value。
- 处理 ERC20 授权 spender。
- 交易提交后写入本地交易历史。

验收：

- FourMeme exactIn 买入可提交。
- FourMeme exactIn 卖出可提交。
- 使用测试代币 `0x10e99a830a5f763a3fa16c27569ac86809964444` 完成买入/卖出路径验证，验收到拉起钱包确认页为止。
- 滑点保护参数正确。
- 交易失败不污染旧报价和历史记录。

## 五、Flap 交易提交

参考来源：

- `D:/items/.tmp/musk-swap3.0/apps/web/src/hooks/useFlapTrade.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/config/abi/FlapAbi.ts`

任务：

- 根据 Flap 报价结果生成 exactIn calldata。
- Flap 合约版本、ABI 和函数参数按 MuskSwap 一致处理，迁移时以 `useFlapConfirm` 为准。
- 使用内盘检测阶段得到的 `quoteTokenAddress / isSell / status`，避免交易阶段重复判断方向。
- 使用当前滑点上限计算 `minOutputAmount`。
- 处理原生币 value。
- 处理 ERC20 授权 spender。
- 交易提交后写入本地交易历史。

验收：

- Flap exactIn 买入可提交。
- Flap exactIn 卖出可提交。
- 使用测试代币 `0x4a7cae6e093e330881d8370bb370af8757fc7777` 完成买入/卖出路径验证，验收到拉起钱包确认页为止。
- Flap 不支持 exactOut 时 UI 将下方接收输入框设为只读，避免进入不可交易方向。

## 六、Four/Flap 交易明细展示

参考来源：

- `D:/items/.tmp/musk-swap3.0/apps/web/src/views/Swap/V3Swap/containers/TradeDetails.tsx`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/views/Swap/V3Swap/containers/FourV2TradeDetails.tsx`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/views/Swap/V3Swap/containers/FlapTradeDetails.tsx`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/views/Swap/components/AdvancedSwapDetails.tsx`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/views/Swap/V3Swap/components/RoutesBreakdown.tsx`

MuskSwap 展示要点：

- 普通 AMM / Router 交易明细：
  - `Minimum received` / `Maximum sold`。
  - `Price Impact`。
  - `Trading Fee`。
  - `Route` / 多路径数量，并可展开查看路由。
- FourMeme 交易明细：
  - 复用通用 `TradeSummary` 的最小接收 / 最大支付。
  - `LaunchTime`，仅当内盘数据存在时显示。
  - `Progress` 百分比和进度条。
  - 剩余可售数量：`There are %amount% %symbol% still available for sale`。
  - 已募集数量：`Raised amount: raisedAmount raisedSymbol / saleRaisedAmount raisedSymbol`。
- Flap 交易明细：
  - 复用通用 `TradeSummary` 的最小接收 / 最大支付。
  - `Tax` 税率。
  - `Progress` 百分比和进度条。
  - 剩余可售数量。
  - 已募集数量；当 `saleRaisedAmount` 为 0 或不存在时不显示。

W 实施任务：

- 新增统一交易明细数据结构，例如：

```ts
export interface SwapTradeDetailsViewModel {
  sourceId: 'routefi' | 'fourmeme' | 'flap';
  priceText?: string;
  slippageText: string;
  minReceivedText?: string;
  maxPaidText?: string;
  priceImpactText?: string;
  tradingFeeText?: string;
  dexTypeText?: string;
  routeText?: string;
  internal?: InternalTradeDetailsViewModel;
}

export interface InternalTradeDetailsViewModel {
  launchTimeText?: string;
  taxRateText?: string;
  progressRateText?: string;
  progressRate: number;
  availableSaleText?: string;
  raisedAmountText?: string;
}
```

- 在 `src/quotes` 或 `src/features/swap` 下新增 detail adapter：
  - `buildRouteFiTradeDetails(...)`：保留现有交易明细字段，兑换路径必须显示币符，不显示原始合约地址。
  - `buildFourMemeTradeDetails(...)`：从 FourMeme quote / detection context 生成 `launchTimeText / progressRate / availableSaleText / raisedAmountText`。
  - `buildFlapTradeDetails(...)`：从 Flap quote / detection context 生成 `taxRateText / progressRate / availableSaleText / raisedAmountText`。
- 内盘 quote result 需要补齐详情字段：
  - FourMeme：`launchTime`、`progressRate`、`amount`、`currency`、`raisedAmount`、`saleRaisedAmount`、`raisedCurrency`。
  - Flap：`taxRate`、`progressRate`、`amount`、`currency`、`raisedAmount`、`saleRaisedAmount`、`raisedCurrency`。
  - 字段来自内盘检测阶段和询价阶段，优先复用已缓存检测数据，避免交易明细再次重复上链读取。
- UI 组件调整：
  - 继续复用现有交易明细容器和展开/收起动画。
- 普通 RouteFi 显示现有字段：价格、滑点、最小接收数量或最大支付数量、DEX 类型、兑换路径；RouteFi source 迁移到 Onchain CA 后继续复用这套展示模型。
  - FourMeme / Flap 在通用字段后追加内盘专属字段。
  - 内盘专属字段在移动端必须单行可读，长数字使用现有数字格式化工具压缩，不允许撑出横向滚动。
  - 进度条使用轻量 CSS 实现，不引入新的 UI 库。
- 文案国际化：
  - `Launch time` / `发射时间` / `發射時間`。
  - `Tax` / `税率` / `稅率`。
  - `Progress` / `进度` / `進度`。
  - `Available for sale` / `剩余可售` / `剩餘可售`。
  - `Raised amount` / `已募集数量` / `已募集數量`。
  - `Trading fee` / `交易手续费` / `交易手續費`。
  - `Exchange path` / `兑换路径` / `兌換路徑`。
- 性能要求：
  - 内盘详情 adapter 和 ABI 读取逻辑继续按 source 懒加载。
  - 交易明细只消费 quote result 和 detection cache，不在渲染阶段直接发起链上读取。
  - 进度条和字段格式化不得引入大体积依赖。

验收：

- RouteFi 交易明细保持现有视觉和字段，不受 Four/Flap 改动影响。
- FourMeme 命中后显示最小接收 / 最大支付、进度、剩余可售、已募集数量；存在发射时间时显示发射时间。
- Flap 命中后显示最小接收 / 最大支付、税率、进度、剩余可售；存在已募集目标时显示已募集数量。
- 所有明细字段走国际化，英文、简体中文、繁体中文都有文案。
- 所有金额、百分比、USD 和小数显示复用现有格式化工具。
- 移动端无横向滚动、无文本溢出。

## 七、提交状态接入

任务：

- `submit-state` 增加内盘 source 的状态判断。
- `SwapPage` 的 `submit` 流程按 `quoteResult.sourceId` 分流。
- 旧 RouteFi Java API 曾走 `signed-multihop-quote`；最新实现应按 Onchain CA 方案由普通兑换 source 调用 `SwapExecutor`。
- Four/Flap 走检测结果绑定的前端 tx plan。
- Four/Flap 输入错误和按钮文案参考 MuskSwap：
  - 未连接钱包：`Connect Wallet` / `连接钱包` / `連接錢包`。
  - 未选币：`Select a token` / `选择代币` / `選擇代幣`。
  - 未输入金额：`Enter an amount` / `输入金额` / `輸入金額`。
  - 余额不足：`Insufficient %symbol% balance` / `%symbol% 余额不足` / `%symbol% 餘額不足`。
  - 已发射：`Launched` / `已发射` / `已發射`。
  - 不可交易：`Trading unavailable` / `暂不可交易` / `暫不可交易`。

验收：

- RouteFi 普通兑换 source 不回退到 Four/Flap，也不继续新增旧 Java API 依赖。
- Four/Flap 不再误请求 RouteFi final quote。
- 按钮文案、loading、授权拆分和批量交易逻辑保持一致。
- FourMeme `progressRate >= 100` 时按钮显示已发射并禁用。
- FourMeme `status !== 0` 时按钮显示暂不可交易并禁用。
- Flap 的链上 `progress` 按 X18 比例输出到前端，`progressRate` 可为 0-1 比例；按钮状态判断前需统一归一化为百分比，满额时显示已发射并禁用。
- Flap `status !== 1` 时按钮显示暂不可交易并禁用。

## 八、测试计划

单元测试：

- pool type 双向检测。
- BSC-only detector 开关。
- Four/Flap 固定募集币种列表匹配。
- FourMeme `_tokenInfos` 二次确认。
- Flap `getTokenV7` 二次确认。
- 内盘检测缓存。
- FourMeme tx plan builder。
- Flap tx plan builder。
- allowance 判断。
- 滑点 minOut 计算。
- source 分流。
- submit-state 对内盘 source 的处理。
- RouteFi trade details adapter。
- FourMeme trade details adapter。
- Flap trade details adapter。
- 内盘详情字段缺失时的隐藏逻辑。
- 交易明细国际化 key 完整性。

页面测试：

- Four/Flap 命中后显示对应 DEX 类型和兑换路径。
- FourMeme 命中后显示进度、剩余可售、已募集数量。
- Flap 命中后显示税率、进度、剩余可售。
- FourMeme 测试代币 `0x10e99a830a5f763a3fa16c27569ac86809964444` 可完成报价、明细、授权状态和交易构造验证，并能拉起钱包确认页。
- Flap 测试代币 `0x4a7cae6e093e330881d8370bb370af8757fc7777` 可完成报价、明细、授权状态和交易构造验证，并能拉起钱包确认页。
- 内盘交易明细不显示原始合约地址和未知代币。
- 内盘命中后不请求旧 API `/v1/signed-multihop-quote`。
- 内盘命中后不请求旧 API `/v1/swap-preview`。
- allowance 不足显示授权。
- allowance 足够直接提交交易。
- 交易成功写入历史。

验证命令：

```bash
pnpm run test:unit
pnpm run build
git diff --check
```

## 九、风险点

- PoolType 合约、FourMeme 合约、Flap 合约地址需要逐链核对。
- 第一阶段仅做 BSC，后续如果扩链必须新增链级配置，不允许复用 BSC 合约地址。
- 双向检测需要避免误判，例如普通 AMM 与内盘同时存在时必须以 Handler 返回的内盘 kind 为准。
- FourMeme `_tokenInfos` 的 `type/status` 语义必须和 MuskSwap 保持一致。
- Flap `getTokenV7` 返回字段需要按链上 ABI 精确映射。
- MuskSwap Four/Flap 合约地址、spender、helper 地址需要逐链核对。
- FourMeme / Flap 合约函数参数必须与链上版本完全匹配。
- FourMeme exactOut 已开放；Flap exactOut 继续不做，避免错误模拟出用户预期之外的最大支付。
- EIP-5792 支持度依赖钱包，必须保留拆分授权/交易的回退路径。
- 内盘交易失败不能回退 RouteFi，否则会产生错误路径。
- 交易明细字段必须来自 quote/detection 上下文，不能为了展示在组件渲染时重复读链。
- MuskSwap 的 `Progress`、`Raised amount`、`Tax` 字段语义需要逐个核对 ABI 返回单位，避免百分比和原始整数单位混用。
- 固定募集币种列表需要随 MuskSwap 后续变更人工同步；本阶段不设计远程动态配置。

## 十、实施顺序

1. 对照 MuskSwap `usePoolType` 抽象内盘 detector。
2. 接入 pool type 双向检测和缓存。
3. 接入 FourMeme `_tokenInfos` 二次确认。
4. 接入 Flap `getTokenV7` 二次确认。
5. 抽象 `InternalTradeTxPlan`。
6. 补 allowance / spender 读取。
7. 做 FourMeme tx plan builder。
8. 做 Flap tx plan builder。
9. 抽象 `SwapTradeDetailsViewModel` 和 RouteFi / FourMeme / Flap detail adapter。
10. 将 FourMeme / Flap quote result 补齐交易明细所需字段。
11. 接入交易明细 UI 和国际化文案。
12. `SwapPage.submit` 按 source 分流。
13. 接入授权与 EIP-5792 批量交易。
14. 接入交易历史。
15. 完成单元测试、页面测试和构建验证。
