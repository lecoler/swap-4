# EVM Swap 轻量持仓与买入价格记录计划

更新时间：2026-08-15

状态：产品口径已确认，尚未修改前端业务代码。

首版只在 BSC Mainnet（Chain ID `56`）启用。代码保持其他 EVM 链可复用，但其他链在余额和
Token/USD 价格能力完成验证前不显示“我的持仓”。Solana 不纳入首版。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../performance-budget.md`](../performance-budget.md)
- [`../design-previews/holdings/README.md`](../design-previews/holdings/README.md)
- [Swap 内嵌持仓模块效果图](../design-previews/holdings/swap-embedded-holdings-module.png)

## 0. 最终口径

本功能是本地、轻量的持仓参考工具，核心只做一件事：

> MuskSwap 交易完成链上确认后，记录该笔 ERC-20 买入的参考价格，并展示买入均价、当前
> 持仓和参考浮盈亏。

| 项目 | 首版要求 |
| --- | --- |
| 模块位置 | 与“Musk节目单”共用 Swap 辅助区域，通过页签切换 |
| 记录时机 | 复用现有“链上交易提示”的 receipt 状态逻辑，只在 `success` 回调中读取信息并持久化 |
| `submitted` 阶段 | 持仓模块什么都不做：不记录、不缓存、不计算价格、不创建中间状态 |
| 资产范围 | 只统计 ERC-20；Native 不展示、不记录、不参与汇总 |
| Wrapped Native | 按普通 ERC-20 统计 |
| 持仓余额 | 以当前链上余额为准 |
| 收益定位 | 仅供参考，不是严格会计、税务或历史分析 |
| 数据位置 | 当前浏览器本地，按链和钱包隔离 |
| 操作 | 每行提供“买入”和“卖出”，只回填 Swap 币对 |

效果图只参考布局；其中旧字段、面板内“收起”和“查看完整分析”均不实现。

## 1. 功能范围

### 1.1 要实现

1. 提供“Musk节目单 / 我的持仓”页签。
2. 展示当前钱包、当前链的已知 ERC-20 正余额持仓。
3. 交易提示确认 Swap 成功时记录输出币买入数量和参考价格。
4. 连续买入同一代币时计算移动加权平均买入价。
5. 卖出或转出时减少本地跟踪数量，保留剩余部分的买入均价。
6. 复用当前余额和 Token/USD 现价，显示参考市值与参考浮盈亏。
7. 买入、卖出只准备右侧 Swap 表单，不自动提交或请求签名。

### 1.2 不实现

- 已实现收益、税务成本、收益曲线、报表、导出或详情页。
- 历史区块、Transfer 日志、Swap 事件和旧 `TradeRecord` 的成本恢复。
- 新的 pending 数据库、批次状态机或页面关闭后的确认恢复。
- 税币实际到账、价格影响、Gas 和授权 Gas 的精确核算。
- 多标签页强一致或跨设备、跨浏览器同步。
- Token Registry 和已导入代币以外的任意合约资产扫描。

如果页面在交易确认前关闭，本次买入价格可以不记录；这是首版明确限制。

## 2. 界面与交互

### 2.1 辅助面板

桌面宽屏沿用现有 `780px + 430px` 布局；`1280px` 以下继续先显示 Swap 主卡，再显示辅助
面板。

```text
[ Musk节目单 ] [ 我的持仓 ]                         [ 刷新 ]
```

- 使用 `tablist`、`tab`、`tabpanel`、`aria-selected` 和方向键切换语义。
- Swap 工具栏现有按钮仍是唯一的辅助面板显隐入口。
- 刷新只作用于当前页签。
- 持仓刷新只强制刷新已有记录或当前已展示的代币，不重新扫描完整 Token List。
- 页签和显隐状态写入 `w.userPreferences.v2`；新增字段同步偏好 compaction 白名单。

### 2.2 汇总与列表

顶部显示：

- **总资产**：具有当前价的 ERC-20 市值之和，并标注“不含原生币”。
- **参考浮盈亏**：同时具有买入均价和当前价的持仓浮盈亏之和。

桌面每行显示：

| 列 | 内容 |
| --- | --- |
| 资产 | 头像、币符、省略合约地址和复制按钮 |
| 持仓 | 当前余额，第二行显示参考市值 |
| 买入均价 | 本地成功交易记录得到的移动平均价 |
| 当前价 | Handler/V2 Token/USD 价格 |
| 参考浮盈亏 | 金额和百分比 |
| 操作 | “买入”和“卖出” |

展示规则：

- Native 零地址不得成为持仓 key、展示地址或复制内容；Wrapped Native 正常展示。
- 地址使用 viem `getAddress()` 转为 EIP-55，再复用 `compactAddress()` 和
  `CopyIconButton`。
- 头像复用 `TokenAvatar` 及现有回退。
- 默认按有效市值降序；无价格项排在后面。
- 当前余额为零的代币不展示。
- 买入均价或当前价缺失时显示 `--`，不得按零计算收益。
- 缺失项存在时，汇总显示“部分统计”。
- 不允许点击整行进入详情。

### 2.3 移动端

`1280px` 以下使用逐币卡片，展示资产、地址、余额/市值、买入均价/当前价、参考浮盈亏和
买卖按钮。页面不得横向滚动，也不新增局部嵌套滚动。

### 2.4 买入与卖出

新增纯函数 `resolveEvmHoldingTradePair()`，内部复用 `applySwapTokenPairSelection()`：

- 买入：当前代币作为接收币。
- 卖出：当前代币作为支付币。
- 对手币继续使用现有 pair policy。
- 清空旧金额和旧报价，把编辑侧恢复为 Exact Input 支付侧，并滚动到 Swap 卡。
- 不自动填 MAX、不自动提交、不请求钱包签名。
- 代币不可交易时显示现有本地化提示，不修改当前币对。

## 3. 轻量本地记录

### 3.1 存储

首版使用一个有界 localStorage 记录，不建立独立持仓数据库：

```text
w.evmHoldings.v1:<chainId>:<walletLowercase>
```

该动态 key 必须登记到 `local-storage-evm-keys.ts` 并通过 `check:storage-keys`。

```ts
interface EvmHoldingRecord {
  tokenAddress: `0x${string}`;
  symbol: string;
  decimals: number;
  trackedAmountUnits: string;
  averageBuyPriceUsd?: string;
  priceStatus: 'recorded' | 'estimated' | 'unknown';
  updatedAt: number;
}

interface EvmHoldingsState {
  schemaVersion: 1;
  records: EvmHoldingRecord[];
  recentConfirmationKeys: string[];
}
```

约束：

- 每个链和钱包最多保留 200 个代币记录。
- 最多保留最近 100 个成功交易哈希，用于阻止 success 回调重复记录。
- token key 使用小写地址，展示时再转 EIP-55。
- Native 零地址不得写入；Wrapped Native 可以写入。
- 存储不可用时提示“本地持仓记录不可用”，但不影响 Swap。
- “清空交易历史”不删除持仓；后续如提供清理入口，应独立命名为“清空持仓记录”。

### 3.2 买入均价

```text
新买入均价 =
  (原跟踪数量 × 原买入均价 + 本次买入数量 × 本次买入价)
  ÷ (原跟踪数量 + 本次买入数量)
```

- 第一笔有效买入直接使用本次买入价。
- 后续买入更新移动平均。
- 已有正余额但均价 unknown 时，后续首次取得有效买入价或当前价，可以把整仓按该价格标记
  为 estimated；不追溯更早历史。
- recorded 均价与 estimated 数量混合后，整仓状态保持 estimated；只有全部归零后重新买入
  才能恢复为 recorded。
- 卖出只减少跟踪数量，不改变剩余买入均价。
- 数量归零时清空买入均价，下一次买入重新开始。
- 正价格无法安全格式化时按 unknown 处理，不能写成零。

### 3.3 本次买入价

本次买入价只在 receipt `success` 回调执行时计算，直接使用现有链上交易提示流程在该回调
中本来就能取得的交易信息和价格能力，不为持仓模块提前保存交易上下文：

1. 优先使用 `success` 回调当下可取得的输出代币 USD 单价。
2. 没有直接单价，但回调已有输入资产参考 USD 价值和输出数量时，使用“输入资产参考
   USD 价值 ÷ 输出数量”。
3. 必要信息不可用时不补请求历史价格，买入均价保持 unknown。

首版不解析 receipt 日志，也不用交易前后余额差修正税币实际到账；不能为了补齐这些信息
在 `submitted` 阶段增加快照或缓存。

## 4. 链上确认后记录

### 4.1 流程

```text
现有链上交易提示：submitted
        │
        └─ 持仓模块不执行任何动作
        ▼
receipt / batch 状态
        │
   ┌────┴────┐
   ▼         ▼
success   failed / reverted / unknown
   │         └─ 不记录
   ▼
在 success 回调当下取得交易信息和价格
   │
   ▼
交易提示更新为 success，同时写入买入价格；信息不足则保持 unknown
```

实现要求：

- 接在线上交易提示状态更新逻辑或紧邻的 receipt success 回调，不把业务写进
  `TxToastView` 渲染组件。
- 用户关闭提示不能停止 receipt tracking，也不能阻止成功后的记录。
- `submitted` 阶段不得为持仓新增 localStorage、内存 Map、ref 快照、价格计算或额外请求。
- approval、未确认 batch、unknown、失败、reverted 和拒签均不执行持仓记录。
- `success` 回调缺少必要交易信息或价格时保持 unknown，不补建 submitted 中间状态。
- 成功记录必须带实际交易哈希，并用 `recentConfirmationKeys` 去重。
- 所有 Swap 来源共用同一个 success 入口，包括 RouteFi、`evm-v2-child`、FourMeme、
  OpenFour、Flap、Cheese、BSC 内盘聚合和 Native Wrap/Unwrap。
- 不扩展 `TradeRecord` 承担持仓数据。

### 4.2 交易方向

- Native 买入 ERC-20：只增加 ERC-20。
- ERC-20 卖出为 Native：只减少 ERC-20。
- ERC-20 兑换 ERC-20：减少输入币，同时增加输出币。
- Wrap：按 `success` 回调当下可取得的 Native/USD 参考价增加 Wrapped Native。
- Unwrap：减少 Wrapped Native。
- 自定义 recipient 不是当前钱包时，不增加输出币；输入币仍按卖出减少。
- Native 自身永远不生成记录。

## 5. 余额变化与参考收益

### 5.1 转入和转出

链上余额是界面持仓数量的事实源。本地跟踪数量只用于维护买入均价。

成功刷新已有持仓余额后，按以下简单规则收敛：

- 余额减少：视为按买入均价卖出或转出，只减少跟踪数量，剩余均价不变；差额盈亏按 `0`
  处理，不记录已实现收益。
- 余额增加：视为按原买入均价买入或转入，增加跟踪数量，均价不变。
- 首次识别正余额且没有均价：使用本次已有当前价作为 estimated 均价；没有当前价时保持
  unknown。
- 余额归零：跟踪数量归零并清空均价。
- 余额失败或 unknown：不更新本地记录。

该规则不生成转账历史，也不还原真实转账时间和价格。

### 5.2 候选和现价

候选代币只来自：

- 当前钱包已有本地记录；
- Token Registry 或已导入 ERC-20 中，共享余额缓存已经得到正余额的代币。

持仓模块订阅现有余额缓存，不启动第二份整表扫描。只对已有记录和展示行补充或强制刷新
余额；只为正余额行分组读取价格：

- 普通和内盘代币复用 `HandlerTokenPriceClient`。
- V2 子币复用 `getV2ChildTokenPrices()`。
- 继续复用现有价格缓存和 in-flight 去重。

未注册、未导入且从未交易过的转入代币可能不会自动出现，属于首版限制。

### 5.3 参考计算

```text
参考市值 = 当前余额 × 当前价
参考浮盈亏 = 当前余额 × (当前价 − 买入均价)
参考收益率 = (当前价 − 买入均价) ÷ 买入均价 × 100%
```

- 买入均价必须大于零才能计算收益率。
- 总资产只汇总具有当前价的 ERC-20。
- 总参考浮盈亏只汇总同时具有买入均价和当前价的 ERC-20。
- 缺失值不能按零参加汇总。
- 价格仅用于持仓展示，不进入 Swap 报价、滑点、allowance、calldata 或提交。

## 6. 实现边界与阶段

建议目录：

```text
src/ecosystems/evm/domains/holdings/
├─ types.ts
├─ holdings-storage.ts
├─ holdings-calculation.ts
├─ holdings-recorder.ts
└─ holdings-pair-selection.ts

src/ecosystems/evm/features/swap/holdings/
├─ EvmSwapAuxiliaryPanel.tsx
├─ HoldingsPanel.tsx
├─ use-holdings-controller.ts
└─ holdings.css
```

加载边界：

- `SwapPage` 已接近 24KiB 硬上限；现有节目单请求和辅助区域渲染应收敛到异步
  `EvmSwapAuxiliaryPanel`，不能把持仓控制器静态加入 `SwapPage`。
- 持仓存储、计算、价格和样式仅在辅助面板可见且选择“我的持仓”后加载。
- Solana 继续使用现有 `TokenRankingPanel`，不引入 EVM 持仓逻辑。
- 不新增依赖，不让 viem、Multicall 或余额 runtime 回流首屏。
- 首版显式只允许 Chain ID `56`。
- 文案同步 `en-US`、`zh-CN`、`zh-TW`、`ko-KR`、`ja-JP`。

实施顺序：

1. 实现有界存储、均价、卖出减量、余额差异和交易哈希去重纯函数。
2. 在链上交易提示的 success 边界接入轻量 recorder。
3. 建立异步辅助面板、持仓列表、余额/现价控制器和买卖回填。
4. 完成测试、BSC mock/人工验收和稳定文档收敛。

## 7. 测试与验证

必测场景：

- submitted 阶段不写入、不缓存、不计算价格，也不创建持仓中间状态；receipt success 后
  才调用 recorder。
- failed、reverted、unknown、approval 和拒签不写入。
- 相同交易哈希重复 success 只处理一次。
- 连续买入更新移动平均；部分卖出均价不变；全部卖出清空均价。
- 转出减少数量且均价不变；转入沿用均价。
- 首次正余额可用当前价建立 estimated 均价，缺价格保持 unknown。
- Native 不记录、不展示、不汇总；Wrapped Native 正常记录。
- ERC-20/Native、ERC-20/ERC-20、Wrap/Unwrap 和 custom recipient 方向正确。
- RouteFi、V2、FourMeme、OpenFour、Flap、Cheese 和 BSC 内盘聚合共用 success 入口。
- 缺均价或当前价时不显示虚假收益。
- 切链、切钱包不串数据；买卖按钮不调用钱包。
- 五种语言 key 完整。
- `360×568`、`360×740`、`390×844`、`430×932`、`768×900`、`1280×900`
  无横向溢出。

实施阶段至少执行：

```bash
pnpm run lint
pnpm run test:unit
pnpm run check:i18n
pnpm run build
pnpm run check:first-screen-runtime
pnpm run test:e2e
```

发布前执行：

```bash
pnpm run check:full
pnpm run report:bundle
pnpm run measure:first-screen
pnpm run measure:first-quote
```

## 8. 验收与限制说明

验收要求：

- BSC 可以切换“Musk节目单 / 我的持仓”，其他链不显示持仓页签。
- Native 完全排除，Wrapped Native 正常统计。
- submitted 阶段没有持仓动作，只有链上交易提示确认 success 后才读取并记录买入价格。
- 连续买入可以看到移动平均买入价。
- 链上余额、当前价、参考市值和参考浮盈亏按本计划展示。
- 转出只减少数量，转入沿用均价，不统计已实现盈亏。
- 买入、卖出只准备 Swap。
- 缺失数据不产生虚假收益。
- 持仓 runtime 不进入品牌 Loading、SwapPage 静态重依赖或首笔报价关键路径。
- 五种语言、项目视口矩阵和现有质量门禁通过。

界面或 Tooltip 显示：

> 买入均价和浮盈亏来自当前浏览器记录，仅供参考。历史交易、页面关闭期间确认的交易、
> 未识别代币、税币实际到账和链上手续费可能未计入。

## 9. 文档维护

本计划未实施，不更新 `project-status.md` 宣称功能已上线。实施完成后：

1. 把 ERC-20-only、确认成功后记录买入价格、Native 排除和参考收益口径写入
   `project-rules.md`。
2. 在 `project-status.md` 记录 BSC 启用和验收结果。
3. 在 `frontend-reuse-guide.md` 登记辅助面板、holdings domain 和 success 接线。
4. 如 bundle 基线变化，更新 `performance-budget.md`。
5. 删除本计划，由 Git 历史保留实施过程。
