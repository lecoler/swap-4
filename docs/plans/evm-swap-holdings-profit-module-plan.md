# EVM Swap 内嵌持仓收益模块开发计划

更新时间：2026-08-15

状态：产品方向、首版展示字段、Native 排除范围和转账成本口径已确认；尚未修改前端业务
代码、数据结构或测试。

首期建议：先在 BSC Mainnet（Chain ID `56`）完成实现和真实样本验收，代码结构保持
七条现有 EVM 链可复用；各链仍需在余额与 Token/USD 价格能力通过回归后再启用。
Solana 不纳入首版。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../performance-budget.md`](../performance-budget.md)
- [`../design-previews/holdings/README.md`](../design-previews/holdings/README.md)
- [Swap 内嵌持仓模块效果图](../design-previews/holdings/swap-embedded-holdings-module.png)

## 0. 结论

首版不新增独立持仓路由，把“我的持仓”与现有“Musk节目单”放在 Swap 页面同一个左侧
辅助区域，通过页签切换。持仓模块只承担快速查看与返回交易，不扩展为完整资产分析页。

效果图只作为整体布局参考，以下文字要求优先于图片中仍存在的旧元素：

| 项目 | 首版最终要求 |
| --- | --- |
| 模块位置 | 与“Musk节目单”共用 Swap 左侧辅助区域 |
| 资产范围 | 只统计 ERC-20；Native 不展示、不入账、不参与汇总，Wrapped Native 按 ERC-20 正常统计 |
| 汇总信息 | 显示“总资产”和“总收益”，并明确标注“不含原生币” |
| 代币信息 | 显示头像、币符、币符下方的省略合约地址和复制按钮 |
| 持仓字段 | 显示持仓余额、持仓市值、持仓成本、未实现盈亏 |
| 操作 | 每行提供“买入”和“卖出” |
| 完整分析 | 不显示入口，不新增详情页、详情弹层、收益图表或导出 |
| 收起按钮 | 面板内部不显示“收起”按钮 |
| 面板显隐 | 继续由 Swap 工具栏现有辅助面板入口控制，避免出现第二套显隐按钮 |

该功能可以复用现有 ERC-20 Token metadata、头像、EIP-55 地址、复制按钮、余额缓存、
Handler/V2 Token/USD 价格、选币策略、交易提交回执及节目单延迟加载基础设施。
现有 `TradeRecord` 只有币符和展示金额、最多保留 50 条，缺少代币地址、decimals、
成本快照和可靠成交数量，不能作为收益账本，也不能据此迁移历史成本。首版必须建立
独立、版本化、按链和钱包隔离的本地持仓账本，并用成功的 ERC-20 余额快照对外部转入、
转出形成的净余额差额做幂等对账。

## 1. 目标与非目标

### 1.1 首版目标

1. 在 EVM Swap 页面提供“Musk节目单 / 我的持仓”页签。
2. 按当前项目链和当前连接钱包展示已知 ERC-20 持仓，不做跨链总览；Native 完全排除。
3. 把确认成功的 MuskSwap 兑换，以及成功余额快照识别出的 ERC-20 转入、转出净差额写入
   成本账本；失败、拒签、授权交易和余额读取失败不得写入。
4. 使用当前 ERC-20 链上余额作为“持仓余额”的事实源，本地账本负责数量对账与成本。
5. 复用现有价格能力估算持仓市值与未实现盈亏。
6. “买入/卖出”只更新右侧 Swap 币对、清空旧金额并滚动到交易卡，不直接拉起钱包。
7. 数据缺失时明确显示未知或部分统计，不把未知价格、余额或成本当作零。
8. 保持现有 Swap 报价、allowance、Gas、提交和节目单行为不变。

### 1.2 首版非目标

- 不新增 `/portfolio`、`/holdings` 等路由。
- 不显示“查看完整分析”或类似入口。
- 不实现已实现收益、收益曲线、历史分批、报表导出和税务口径。
- 不支持用户手动修改成本或录入场外交易。
- 不为 Native 建立持仓记录，不展示 Native，也不把 Native 余额、市值或收益纳入汇总。
- 不扫描全链历史交易，也不依赖区块浏览器索引服务恢复旧成本。
- 不还原每一笔链上转账的真实时间与价格；只按两次成功余额快照之间的净差额合成买卖。
- 不把现有本地交易历史按币符猜测成持仓记录。
- 不提供跨设备、跨浏览器或云端同步。
- 不引入自建持仓、报价或签名后端。
- 不把网络 Gas 和授权 Gas 计入首版持仓成本。
- 不在本计划阶段发送交易、修改合约或修改业务代码。

## 2. 界面与交互规格

### 2.1 共用辅助面板

桌面宽屏继续沿用现有 `780px + 430px` 结构：左侧为辅助面板，右侧为 Banner 与 Swap
交易卡。`1280px` 以下继续先显示 Swap 主卡，再在下方显示辅助面板。

辅助面板顶部结构固定为：

```text
[ Musk节目单 ] [ 我的持仓 ]                         [ 刷新 ]
```

- 使用 `tablist`、`tab`、`tabpanel`、`aria-selected` 和方向键切换语义。
- 面板内部不渲染“收起”按钮。
- 现有 Swap 工具栏辅助面板按钮仍是唯一显隐入口。
- 切换页签不清空节目单数据或持仓快照，也不触发重复请求。
- 刷新按钮只刷新当前页签：节目单沿用现有刷新入口；持仓强制刷新当前持仓余额和现价。
- 刷新期间按钮禁用并保留现有旋转反馈。
- 建议在 `w.userPreferences.v2` 增加当前页签和辅助面板显隐字段；首次升级可从现有
  `tokenRankingVisible` 读取一次显隐值，之后统一写入新的辅助面板字段。

### 2.2 汇总区

持仓页签顶部只显示两个汇总卡：

1. **总资产**：当前钱包、当前链中可获得有效 USD 价格的 ERC-20 持仓市值之和，标题或
   Tooltip 明确说明“不含原生币”。
2. **总收益**：成本可计算的 ERC-20 持仓未实现盈亏合计，同时显示金额和收益率。

汇总卡不承担导航行为，不可点击进入其他页面。若合计中包含估算成本，显示“估算”；
若存在未计价或成本未知的持仓，显示低强调度的“部分统计”提示及 Tooltip，不能静默
按零纳入。

### 2.3 桌面持仓列表

桌面表格字段和顺序固定为：

| 列 | 展示内容 |
| --- | --- |
| 资产 | 圆形头像、币符、币符下方的省略合约地址、复制按钮 |
| 持仓余额 | 当前钱包链上余额，按代币精度格式化 |
| 持仓市值 | 当前余额乘以当前 Token/USD 价格 |
| 持仓成本 | 当前仍持有数量对应的累计 USD 成本，不显示平均单价替代 |
| 未实现盈亏 | USD 金额和百分比；盈利使用成功色，亏损使用危险色 |
| 操作 | “买入”和“卖出”按钮 |

其他规则：

- 默认按有效持仓市值从高到低排序；无价格项排在其后，再按币符稳定排序。
- 链上余额为零的项目不展示；记录可为幂等和 metadata 保留，但数量与成本必须归零，
  后续重新买入不得继承已转出或已卖完的旧成本。
- ERC-20 地址先由 EVM adapter 使用 viem `getAddress()` 转为 EIP-55，再交给
  `compactAddress()`、完整 `title` 和 `CopyIconButton`。
- Native 不进入持仓列表，内部 Native 零地址哨兵也不得作为持仓 key、展示或复制；
  Wrapped Native 是普通 ERC-20，按其真实合约地址正常展示与复制。
- 头像优先使用当前 Token Registry 的 `logoUrl`，再复用 `TokenAvatar` 的本地资产和
  币符占位回退；远程图片保持固定尺寸、异步解码和有界并发。
- 不允许点击整行打开详情，不渲染“查看完整分析”。

### 2.4 窄屏与移动端

六列数据不能压缩成不可读表格。`1280px` 以下改为逐币卡片：

```text
头像  币符
      0x1234...abcd  [复制]

持仓余额        持仓市值
持仓成本        未实现盈亏

[ 买入 ]        [ 卖出 ]
```

- 两个汇总卡保持并排；极窄屏允许按现有断点堆叠。
- 数值列右对齐，长币符和长数值截断但保留完整 `title`。
- 买卖按钮至少满足现有触摸热区和 `focus-visible` 规则。
- 页面不得出现横向滚动；面板长内容由页面自然滚动，不引入局部嵌套滚动。

### 2.5 买入与卖出

建议新增纯函数 `resolveEvmPortfolioTradePair()`，内部继续调用
`applySwapTokenPairSelection()`，不能另建一套选币规则。

- **买入**：把当前行代币设为接收币，支付币按当前链既有 pair policy 选择。
- **卖出**：把当前行代币设为支付币，接收币按当前链既有 pair policy 选择。
- 复用节目单购买已有行为：失效旧报价、清空金额、设为 Exact Input 编辑侧、启动选币
  warmup，并平滑滚动到 Swap 卡。
- 仅准备交易表单，不自动填入 MAX、不自动提交、不请求钱包签名。
- 代币已不在当前 Registry 或不再满足当前链交易策略时，显示现有本地化不可用提示，
  不修改当前币对。

### 2.6 页面状态

| 状态 | 展示 |
| --- | --- |
| 未连接钱包 | “连接钱包后查看持仓”，不启动账户余额读取 |
| 正在恢复账本 | 两个汇总骨架和持仓行骨架 |
| 无记录 | “暂无可统计的 ERC-20 持仓”，不把完整 Token List 的零余额渲染出来 |
| 余额读取失败 | 对应余额与依赖字段显示 `--`，保留其他有效行 |
| 价格缺失 | 保留余额和成本，市值与未实现盈亏显示 `--` |
| 成本为估算 | 展示可计算值并标记“估算”或 `≈`，Tooltip 说明成本来源 |
| 成本不完整 | 成本与未实现盈亏显示 `--` 或“部分成本未知”，不得按零成本计算 |
| 刷新失败 | 保留 last-known-good 视图并提供重试，不清空成空列表 |
| IndexedDB 不可用 | 当前会话内存回退并提示“本地记录可能无法保存” |

## 3. 数据口径

### 3.1 持仓身份

首版持仓身份为：

```text
chainId + walletLowercase + erc20TokenAddressLowercase
```

`erc20TokenAddress` 必须是当前链上的非零 ERC-20 合约地址。每次切链或切换钱包必须读取
独立账本、余额和价格，不能把不同链的同地址或不同账户合并。Native 及其内部零地址
哨兵不建立身份；Wrapped Native 保留自己的 ERC-20 合约身份，不能与 Native 合并。
Token metadata 使用地址身份合并，当前正式 Token Registry 覆盖账本中旧的币符、名称和
头像。

### 3.2 余额、成本与市值

- **持仓余额**：当前钱包最新成功的 ERC-20 链上余额；Native 余额不读取、不展示。
- **账本数量**：最近一次成功交易结算或余额差异对账后的 ERC-20 数量基线；对账成功后
  必须与同一份链上余额快照收敛一致。
- **持仓成本**：当前账本数量对应的累计 USD 成本。
- **持仓价格**：对账前 `持仓成本 ÷ 账本数量` 得到的移动加权平均单位成本；只有数量
  大于零且成本可计算时才有效。
- **持仓市值**：`链上余额 × 当前 Token/USD 价格`。
- **未实现盈亏**：`持仓市值 − 当前持仓成本`。
- **未实现收益率**：`未实现盈亏 ÷ 当前持仓成本 × 100%`。

金额和成本计算不能用二进制浮点累计。代币数量保存为最小单位十进制字符串，USD 成本
建议保存为 `1e8` 或更高固定精度的整数十进制字符串，计算时转为 `bigint`，只在展示边界
格式化。

成本状态统一解释为：`complete` 表示按本计划成本口径可完整计算（可以包含
`transfer-carry`）；`estimated` 表示至少一部分使用现价或执行快照估算；`unknown` 表示
仍有数量缺少可用成本。状态描述的是本地口径完整度，不代表已还原真实链上成交历史。

### 3.3 MuskSwap 加仓与减仓

首版采用移动加权平均成本法：

```text
买入后数量 = 原账本数量 + 实际到账数量
买入后成本 = 原持仓成本 + 本次买入成本

卖出移除成本 = 原持仓成本 × 本次卖出数量 ÷ 原账本数量
卖出后数量 = max(0, 原账本数量 − 本次卖出数量)
卖出后成本 = max(0, 原持仓成本 − 卖出移除成本)
```

- 本次买入成本优先使用交易确认时的输入资产 USD 价值。
- 输入价格缺失时，可使用确认时输出资产 USD 价值作为“估算成本”候补，并记录来源。
- 两侧价格都缺失时写入数量但标记成本未知，后续不能用当前价格倒填历史成本。
- 交易税和 Swap 内部费用通过“实际支出/实际到账”自然反映；Gas 与授权 Gas 首版不计入。
- Native 可以作为 ERC-20 买入成本或卖出对价的估值来源，但自身始终不生成持仓记录。
- Native 买入 ERC-20 时，只增加 ERC-20 持仓；ERC-20 卖出为 Native 时，只减少 ERC-20
  持仓。Wrap 只增加 Wrapped Native 持仓，Unwrap 只减少 Wrapped Native 持仓。
- Native Exact Input 使用提交的精确输入金额估值，不能用钱包 Native 余额差，以免把 Gas
  误算为 ERC-20 成本；Exact Output 优先使用可解析的实际兑换输入，不能把 `tx.value`
  上限直接当作实际支出，无法解析实际值时按 Executable Quote 的预期输入记为
  `estimated`。

### 3.4 转账与外部余额差异对账

每次获得最新、成功且未过期的 ERC-20 余额快照后，以快照余额和账本数量的净差额执行
一次合成买卖。该规则用于外部转账，也统一兜底空投、销毁、反射币和 rebase 等无法从
余额快照区分的变化：

```text
余额净差额 = 最新成功链上余额 − 对账前账本数量

净转出数量 = abs(min(0, 余额净差额))
转出移除成本 = 对账前持仓成本 × 净转出数量 ÷ 对账前账本数量
合成卖出收入 = 转出移除成本
转出已实现盈亏 = 合成卖出收入 − 转出移除成本 = 0

净转入数量 = max(0, 余额净差额)
转入增加成本 = 净转入数量 × 对账前持仓价格
```

- **转出按卖出处理**：以对账前持仓价格合成卖出，按比例移除数量和成本；卖出收入被
  定义为移除成本，因此该笔转出的已实现盈亏固定为 `0`。首版不展示或累计这笔合成
  收入和已实现盈亏。
- **转入按买入处理**：已有可计算持仓价格时，以该价格增加数量和成本，移动加权平均
  持仓价格保持不变；成本状态沿用对账前状态（`complete` 仍为 `complete`，`estimated`
  仍为 `estimated`），并追加成本来源 `transfer-carry`。
- **首次持有或空仓后转入**：此时没有可用持仓价格，以该余额快照对应的有效 Token/USD
  现价作为起始持仓价格并标记 `estimated`，使入账时点的未实现盈亏为 `0`。现价也不可用
  时只记录数量并标记 `unknown`，后续不得用更晚价格倒填。
- **原成本已不完整**：不能从不完整成本推导持仓价格；转入即使能记录当时现价，整仓仍
  保持 `unknown`，直到该仓数量全部归零后重新建立成本。部分转出按比例移除当前已记录的
  成本部分并继续保持 `unknown`，其合成转出盈亏在业务口径上仍固定为 `0`。
- 转出后数量为零时，账本数量和成本都归零，成本状态重置为 `complete` 且清空成本来源；
  不得保留旧单位成本供下一次转入继承。
- 对账提交后把账本数量原子更新为本次成功快照余额。重复处理同一余额不会再次产生合成
  买卖；余额为 unknown、失败或已被更新请求淘汰时不得修改账本。
- MuskSwap 成功结算时，先按本规则对账可用的交易前余额，再应用该笔已知交易，最后只把
  交易后余额与预期账本数量的剩余差额作为外部转账；交易前余额不可用时跳过第一步。
  该顺序既保留转账发生时的持仓价格，也避免同一笔 Swap 被重复计算。
- 两次快照之间发生多次转入、转出时只能识别净差额，并统一使用本次对账规则；首版不
  扫描 Transfer 日志，也不声称还原了每笔转账的真实价格。
- 以上“买入/卖出”仅是本地成本账本事件，不发送链上交易、不写入交易历史，也不触发
  钱包签名。

### 3.5 总资产与总收益

```text
总资产 = 所有具有有效现价 ERC-20 持仓的市值之和
总收益 = 所有成本状态为 complete 或 estimated 且具有有效现价持仓的未实现盈亏之和
总收益率 = 总收益 ÷ 参与收益统计的持仓成本之和
```

- Native 不参与任何持仓数量、市值、成本或收益合计；Wrapped Native 按 ERC-20 参与。
- “总收益”在首版只表示当前持仓的未实现盈亏，不包含历史已实现收益。
- 参与项只要存在 `estimated` 成本，总收益和总收益率必须标记为“估算”。
- 存在遗漏项时仍可显示可计算合计，但必须同时显示“部分统计”和遗漏数量。
- 价格、成本或余额 unknown 不能按 `0` 参与任何合计。

## 4. 数据来源与本地账本

### 4.1 现有能力复用

| 数据 | 复用入口 | 约束 |
| --- | --- | --- |
| Token metadata | 当前 Token Registry、静态 Token List、自定义代币 metadata cache | 正式 Registry 同地址数据优先 |
| 头像 | `TokenAvatar` / `TokenAvatarView` | 固定尺寸与失败回退 |
| 地址 | `TokenAddressLine`、`compactAddress()`、`CopyIconButton` | 只接受非零 ERC-20 地址并使用 EIP-55；Native 不进入持仓 |
| 余额 | `getTokenBalanceSnapshot()`、`loadTokenBalances()` | 只读 ERC-20；按 chain/account/token 隔离；unknown 不当零 |
| 普通与内盘价格 | `HandlerTokenPriceClient`、Handler pool-kind 能力 | 使用既有 60 秒内存价格缓存 |
| V2 子币价格 | `getV2ChildTokenPrices()` | 与普通 Handler token 分组读取 |
| 买卖币对 | `applySwapTokenPairSelection()` | 不绕过现有 common token/V2 特例策略 |
| 交易终态 | 现有 receipt tracking 与 post-tx refresh | 只有 success 才入账 |

持仓候选集为“当前链可枚举的正式 Token Registry + 已导入自定义 ERC-20 + 本地 position
记录”的地址并集，统一过滤 Native 零地址哨兵。这样才能识别尚无 position 的首次转入；
未注册且从未导入的任意合约无法在不使用索引服务的前提下自动发现，首版不承诺覆盖。
候选余额按既有批次能力读取，但零余额不渲染为持仓行。

持仓价格控制器应一次按地址去重并分组读取，不能为每一行创建独立轮询。价格只用于持仓
展示和成本估值，不得进入报价、滑点、授权金额、calldata 或交易提交。Native 价格只可
复用交易准备阶段已有快照，为 Native 与 ERC-20 兑换的一侧估值；不能因此创建 Native
持仓或启动 Native 持仓轮询。

### 4.2 独立数据库

建议新增 IndexedDB：

```text
database: w.portfolio.v1
stores:
  positions          # 当前成本状态，按 chain/account/token 隔离
  pending-swaps      # 已提交但尚未可靠解析终态的捕获快照
  processed-swaps    # 交易幂等键，防止恢复与多标签页重复入账
```

建议的核心记录：

```ts
interface PortfolioPositionRecord {
  schemaVersion: 1;
  chainId: number;
  wallet: `0x${string}`;
  tokenAddress: `0x${string}`;
  symbol: string;
  name?: string;
  decimals: number;
  logoUrl?: string;
  trackedAmountUnits: string;
  costUsdScaled: string;
  costStatus: 'complete' | 'estimated' | 'unknown';
  costSources: Array<
    | 'muskswap'
    | 'execution-fallback'
    | 'transfer-carry'
    | 'transfer-market'
  >;
  lastBalanceObservedAt?: number;
  updatedAt: number;
}

interface PendingPortfolioSwap {
  schemaVersion: 1;
  chainId: number;
  wallet: `0x${string}`;
  txHash: `0x${string}`;
  recipient: `0x${string}`;
  sourceId: string;
  tokenIn: TokenSnapshot;
  tokenOut: TokenSnapshot;
  submittedAmountInUnits: string;
  submittedAmountOutUnits: string;
  preTradeBalanceInUnits?: string;
  preTradeBalanceOutUnits?: string;
  inputPriceUsdScaled?: string;
  outputPriceUsdScaled?: string;
  createdAt: number;
}
```

实际实现可拆分类型，但必须满足：

- `positions` 只允许非零 ERC-20 合约地址；地址统一小写作为 key，展示时再转换 EIP-55。
- `PendingPortfolioSwap.tokenIn/tokenOut` 可以保留 Native 快照作为 ERC-20 成本估值上下文，
  但 settlement 不得为 Native 写入 `positions`。
- `costSources` 保存去重后的聚合来源；`lastBalanceObservedAt` 只在成功余额快照完成对账时
  更新，unknown 或失败读取不得推进。
- `txHash + chainId + wallet` 保证幂等。
- `positions` 与 `processed-swaps` 在同一个数据库事务内原子更新。
- 每次成功余额差异对账也必须在单个 readwrite 事务内重读最新 position、计算差额并按
  “旧账本数量 → 新快照余额”提交；控制器用 request epoch 丢弃晚到的旧响应，避免旧
  快照覆盖新账本。
- 多标签页重复 receipt、页面恢复和 pending 重试不得重复加仓。
- 数据库升级处理 `versionchange/blocked`；失败回退当前会话内存，不能清空旧数据。
- 持仓业务数据不得写入 `w.userPreferences.v2`；偏好中只保存面板显隐和当前页签。
- “清空交易历史”不能连带删除持仓成本账本。

### 4.3 不迁移现有交易历史

现有 `w:tx-history:<chainId>:<wallet>` 只保存展示用途字段，且：

- 没有 token address 和 decimals；
- 金额可能是提交时展示值，不保证税币实际到账量；
- 最多只保留 50 条；
- 审批、batch、wrap、swap 共用记录类型。

因此首版不迁移或猜测旧交易。功能首次对某个已知 ERC-20 取得正余额时，按 3.4 的“首次
持有”规则把该余额视为合成转入：有同快照有效现价时按现价建立 `estimated` 成本，没有
现价时标记 `unknown`，绝不按零成本入账。模块底部可以显示纯文本说明“历史成交不追溯；
首次识别余额和外部转入按持仓规则估算成本”，但不附带“完整分析”链接。

## 5. 成交捕获流程

### 5.1 推荐流程

```text
提交前已准备的 ERC-20 余额、两侧价格与 Executable Quote
                    │
                    ▼
生成 PendingPortfolioSwap（不新增点击阶段 RPC）
                    │
                    ▼
钱包提交交易 → receipt success / reverted / unknown
                    │
          ┌─────────┴─────────┐
          ▼                   ▼
       success              reverted
          │                   │
          ▼                   └─ 删除 pending，不更新持仓
强制读取本次涉及的 ERC-20 余额（Native 侧跳过）
          │
          ▼
对账可用的交易前余额 → 结算已知交易 → 对账交易后剩余差额
          │
          ▼
原子更新 positions + processed-swaps
          │
          ▼
刷新持仓快照、价格与汇总 UI
```

### 5.2 接入要求

- 不扩展 `TradeRecord` 承担成本账本；交易历史和持仓账本分别维护。
- 在 RouteFi、`evm-v2-child`、FourMeme、OpenFour、Flap 和 Native Wrap/Unwrap
  共享的成功回执边界增加一次 portfolio settlement hook。
- Approval、reset approval、失败交易和只有 batchId 且无法取得实际 Swap txHash 的状态
  不得写入最终持仓。
- 提交时只能使用已在 readiness 中准备好的余额、Executable Quote 和价格快照，不得因
  持仓功能在按钮点击后新增余额、价格或独立 `eth_call`。
- receipt success 后复用现有强制余额刷新；ERC-20 实际支出、到账优先使用前后余额差，
  并在同一次 settlement 中把最终成功余额作为新的账本数量基线。
- Native 输入不能用“余额差”计算支出，否则会把 Gas 算入成本；Exact Input 使用提交的
  精确输入金额。Exact Output 优先使用可解析的实际兑换输入，不得把 `tx.value` 上限当作
  实际支出；只能使用 Executable Quote 预期输入时标记 `estimated`。Native 输出和
  Wrap/Unwrap 同样只更新涉及的 ERC-20 position，不读取或写入 Native position。
- 自定义 recipient 不等于当前钱包时，不把输出代币记入当前钱包持仓；若输入代币来自
  当前钱包，仍按实际支出减少其账本数量与成本。
- 余额差不可得时允许回退确认的执行快照金额，但记录为 `estimated`，不能伪装成精确值。
- 非交易刷新得到成功余额后，直接按 3.4 对“余额 − 账本数量”的剩余净差额对账；同一
  快照收敛后再次刷新不得重复记为转账。
- 任一余额为 unknown、读取失败或响应已过期时，保留 last-known-good 与原账本，不执行
  转入、转出合成事件。
- receipt 监听因 RPC 故障而未知时保留 pending；下次进入同链同账户时有限重试，不得把
  unknown 当 success 或 failed。

## 6. 持仓运行时与加载边界

建议目录：

```text
src/ecosystems/evm/domains/portfolio/
├─ types.ts
├─ portfolio-database.ts
├─ portfolio-ledger.ts
├─ portfolio-calculation.ts
├─ portfolio-balances.ts
├─ portfolio-prices.ts
├─ portfolio-settlement.ts
└─ portfolio-pair-selection.ts

src/ecosystems/evm/features/swap/portfolio/
├─ PortfolioPanel.tsx
├─ PortfolioPositionRow.tsx
├─ portfolio-feature.ts
├─ use-portfolio-controller.ts
└─ portfolio.css
```

文件名可按实施时现有分层微调，但需保持以下边界：

- `SwapPage` 只保留页签状态、lazy loader、买卖回调和薄 view model 接线。
- 账本、价格和余额控制器不得静态进入 EVM 品牌 Loading 或 App 壳。
- 持仓 runtime 只在辅助面板可见、选择“我的持仓”且钱包已连接后加载。
- 节目单 tab 不应下载持仓数据库与价格 runtime；持仓 tab 也不应刷新节目单 payload。
- 初次自动加载必须排在 Swap 主卡、缓存 Banner 和首笔报价关键窗口之后的低优先级 idle；
  用户主动点击“我的持仓”可提升优先级。
- 模块隐藏、页面不可见或钱包断开时停止周期价格刷新。
- 余额候选从 Registry、自定义代币和 position 地址合并并过滤 Native；读取继续复用现有
  40 个一批、串行批次和 in-flight 去重，不创建第二份余额缓存，也不发起 Native 持仓
  余额请求。
- 余额控制器为每轮刷新分配递增 request epoch，只允许当前轮成功结果对账；过期、失败和
  unknown 结果只保留 last-known-good，不得生成合成转账。
- 当前链持仓现价建议沿用 60 秒 freshness；刷新按钮可以强制绕过本次持仓快照，但不能
  清空全局报价缓存或影响 Swap 当前报价。

EVM 侧建议新增一个轻量 `EvmSwapAuxiliaryPanel` 外壳来管理页签和刷新按钮。Solana
继续使用现有独立 `TokenRankingPanel`，首版不因为 EVM 持仓功能静态引入 EVM runtime。
节目单卡片内容可从现有 `TokenRankingPanel` 提取为可嵌入内容，避免复制数据和交互逻辑。

## 7. 预计接线位置

| 位置 | 计划变化 |
| --- | --- |
| `SwapPage.tsx` | 辅助面板页签、lazy feature、持仓 view model、买卖回填 |
| `SwapPanel.tsx` / shared swap view | 把排名专用显隐语义收敛为辅助面板语义 |
| `shared/token-ranking/**` | 保留 Solana 包装器，为 EVM 提供无重复 header 的可嵌入内容 |
| `shared/preferences/user-preferences.ts` | 增加辅助面板显隐与活动页签可选字段 |
| `domains/history/trade-history.ts` | 不改变成本语义；必要时只保留现有历史展示 |
| Swap submit/receipt runtime | 成功终态调用独立 portfolio settlement hook |
| post-tx refresh | 向 settlement 提供同一笔交易的强制余额结果，不重复读取 |
| `domains/portfolio/**` | 新增账本、计算、余额、价格和幂等恢复 |
| `features/swap/portfolio/**` | 新增持仓 UI、状态与异步样式 |
| i18n | 同步英文、简中、繁中核心文案 |
| tests | 新增账本、计算、UI、恢复、响应式和 E2E 覆盖 |

## 8. 分阶段实施

### 阶段一：账本与计算纯函数

1. 定义版本化 position、pending、processed 类型。
2. 实现 IndexedDB 打开、升级、原子写入、幂等和内存回退。
3. 实现加权平均加仓、减仓、转入合成买入、转出零盈亏合成卖出、成本状态与汇总计算。
4. 完成 BigInt 边界、极小数、超大 decimals、重复余额快照和重复 txHash 单元测试。

完成标准：不接 UI 也能用固定输入稳定生成持仓快照，任何 unknown 都不会变成零。

### 阶段二：交易成功捕获

1. 从提交快照保存 token、amount、recipient 和价格上下文。
2. 在成功 receipt 后复用强制余额刷新解析实际数量。
3. 覆盖普通 Swap、Exact Input/Output、税币、batch、custom recipient 和 Wrap/Unwrap，
   验证 Native 只参与 ERC-20 估值、不产生 position。
4. 实现 pending 恢复、reverted 清理和多标签页幂等。

完成标准：同一交易无论即时确认、页面恢复或重复回调，只改变账本一次。

### 阶段三：持仓余额与价格控制器

1. 合并当前 Token Registry、自定义代币和账本地址，过滤 Native，形成可发现候选集。
2. 复用共享余额缓存读取当前链上 ERC-20 余额，并按净差额幂等执行转账对账。
3. 将普通/内盘 token 与 V2 子币分组读取 Token/USD 价格。
4. 建立 visible-only 周期刷新、手动刷新和 last-known-good 状态。

完成标准：切链、切账户、隐藏模块和 RPC 单项失败均不会串数据或清空有效快照。

### 阶段四：共用面板与持仓 UI

1. 建立辅助面板 tab shell，去掉图片中的“收起”按钮。
2. 实现两个汇总卡和规定的六列表格。
3. 实现移动端逐币卡片。
4. 复用头像、EIP-55 地址、复制、格式化和骨架组件。
5. 实现买入/卖出回填，并移除“查看完整分析”。

完成标准：UI 字段、顺序和交互与本计划一致，且桌面/移动端无溢出。

### 阶段五：门禁、验收与文档收敛

1. 完成单元、组件、i18n、构建、首屏边界和 E2E。
2. 在 BSC 使用用户明确授权的小额真实交易完成买入、卖出和刷新人工验收。
3. BSC 验收通过后，再按链验证余额、普通 Handler 价格和 V2 专用价格能力。
4. 上线时把稳定结论移入 `project-rules.md`、`project-status.md` 和
   `frontend-reuse-guide.md`，删除本计划文档。

## 9. 测试计划

### 9.1 单元与组件测试

- 连续买入使用加权平均成本。
- 部分卖出、全部卖出和超出账本数量的卖出不会产生负数。
- Native 不生成 position、不显示持仓行、不触发持仓余额读取且不参与任一汇总。
- Wrapped Native 使用真实 ERC-20 地址正常生成 position 并参与汇总。
- 外部转出按对账前持仓价格合成卖出，数量与成本同比减少，已实现盈亏固定为零。
- 外部转入按对账前持仓价格合成买入，增加数量和成本且平均持仓价格保持不变。
- 首次持有或空仓后转入使用同快照现价建立 `estimated` 成本，现价缺失则保持 `unknown`。
- 原成本 unknown 时转入不会倒填旧成本，全部转出归零后才可重新建立成本。
- 相同余额快照重复处理不重复买卖，旧请求晚到、余额失败或 unknown 不修改账本。
- MuskSwap 已知余额变化不会再被外部转账对账重复计算。
- 交易前存在未对账转账时先按交易前持仓价格处理，再结算 MuskSwap。
- 多次转入转出夹在两次快照间时只按净差额处理。
- 缺余额、缺价格和缺成本不会按零参与汇总。
- 总资产、总收益和总收益率公式正确；估算成本触发“估算”，unknown 触发“部分统计”。
- 数据库版本升级、blocked、内存回退与 txHash 幂等。
- pending success/reverted/unknown 恢复。
- custom recipient 不新增当前钱包输出持仓。
- ERC-20 余额差与 Native 输入金额使用正确来源；Exact Output 不把 `tx.value` 上限当成本，
  Native 侧绝不写入 position。
- 普通 Handler 与 V2 子币价格分组且进行中请求去重。
- 切链、切账户和同地址不同链完全隔离。
- 页面显示头像、币符、省略 EIP-55 地址、复制、余额、市值、成本、盈亏和买卖操作。
- UI 不存在“查看完整分析”和面板内“收起”按钮。
- tab/tabpanel、刷新 loading、键盘切换、复制反馈和 `focus-visible` 语义正确。
- 买入/卖出只回填币对并清空金额，不调用 submit 或钱包 provider。
- `1280/860/640/480` 断点无横向溢出。

### 9.2 E2E

1. 连接 mock EVM 钱包并打开“我的持仓”。
2. 使用 mock receipt 完成一笔成功买入，持仓行和汇总更新。
3. 页面刷新后账本仍可恢复。
4. 点击买入/卖出，右侧 Swap 币对正确且没有钱包请求。
5. 合约地址复制值为完整 EIP-55 地址。
6. 失败或 reverted Swap 不产生持仓成本。
7. 切换账户与链后不显示上一上下文数据。
8. 手机视口显示卡片布局且页面无横向滚动。
9. 模拟外部 ERC-20 转出后成本同比减少且转出盈亏为零；重复刷新不再次减少。
10. 模拟外部 ERC-20 转入后按原持仓价格增加成本；首次转入按快照现价标记估算。
11. Native 有余额或参与 Swap 时不出现 Native 持仓行，Wrapped Native 仍正常出现。

E2E 继续使用记录请求并返回固定哈希/receipt 的 mock 钱包，不要求真实扩展签名或链上广播。
真实交易只进入后续人工验收。

### 9.3 验证命令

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

## 10. 首版验收标准

- [ ] “Musk节目单 / 我的持仓”在同一辅助面板中切换。
- [ ] 面板内部没有“收起”按钮。
- [ ] 持仓模块没有“查看完整分析”及任何详情入口。
- [ ] 每行显示头像、币符、省略且可复制的地址、余额、市值、成本、未实现盈亏和操作。
- [ ] Native 不生成持仓记录、不显示、不读取持仓余额且不参与总资产或总收益；Wrapped
      Native 作为 ERC-20 正常统计。
- [ ] 总资产和总收益按本计划公式计算，并正确标记估算成本和部分统计。
- [ ] 只有确认成功的 MuskSwap 交易和最新成功 ERC-20 余额快照更新成本账本。
- [ ] 当前 ERC-20 链上余额是持仓余额事实源。
- [ ] ERC-20 转出按持仓价格合成卖出并保持该转出盈亏为零；转入按持仓价格合成买入。
- [ ] 首次或空仓后转入在有现价时以该价格建立估算成本，无现价时不按零成本计算。
- [ ] 失败、授权、拒签、unknown receipt 不会误入账。
- [ ] 买入/卖出只准备右侧 Swap，不直接调用钱包。
- [ ] 数据按链、账户和 token 隔离，重复回调保持幂等。
- [ ] 无法识别成本或价格时不产生虚假收益。
- [ ] 持仓 feature 不进入品牌 Loading 或首笔报价关键闭包。
- [ ] 桌面与移动端通过自动化和人工视觉验收。

## 11. 风险与控制

| 风险 | 控制 |
| --- | --- |
| 现有交易历史信息不足 | 不迁移、不按币符猜测，建立独立账本 |
| 税币实际到账与报价不同 | receipt 后优先使用余额差，失败才使用 estimated 快照 |
| 外部转账没有真实成交价 | 按持仓价格合成买卖；转出盈亏固定为零，首次转入才用同快照现价 |
| 两次快照间存在多笔相反方向转账 | 只按净差额对账，并在文案中明确不还原单笔转账历史 |
| 首次转入的是未注册合约 | 仅覆盖 Registry、已导入代币和旧 position；不伪装成全链资产扫描 |
| Native 被误算进资产 | position 层拒绝零地址，候选和汇总双重过滤；Wrapped Native 保留真实地址 |
| 价格能力部分失败 | 保留行和 last-known-good，逐项 unknown，不阻断 Swap |
| 自定义 recipient 误算成当前钱包资产 | recipient 不同则不增加输出持仓 |
| receipt 重复回调 | processed store 与数据库事务幂等 |
| IndexedDB 被禁用或清理 | 内存回退并明确提示，不上传服务器 |
| 持仓轮询抢占报价 | delayed idle、visible-only、分组读取、共享缓存和 quote critical gate |
| 共用面板破坏 Solana 节目单 | EVM 外壳独立接线，Solana 保持现有包装器 |
| 财务文案让用户误认为精确收益 | 明确“估算”“部分统计”和首版成本边界 |

## 12. 文档维护

本计划处于未实施状态，不应更新 `project-status.md` 宣称功能已上线。实施完成后：

1. 把 ERC-20-only、Native 排除、Wrapped Native 保留和转账合成买卖规则加入
   `project-rules.md`。
2. 在 `project-status.md` 记录已启用链、数据口径和验收结论。
3. 在 `frontend-reuse-guide.md` 登记辅助面板、portfolio domain、账本和提交接线。
4. 如首屏或 bundle 基线变化，更新 `performance-budget.md` 最近一次可复现结果。
5. 删除本计划，并由 Git 历史保留实施过程。
