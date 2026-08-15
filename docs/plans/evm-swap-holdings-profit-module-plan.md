# EVM Swap 轻量持仓与买入价格记录计划

更新时间：2026-08-15

状态：历史记录成交价格前置能力已实现；持仓面板、成本账本和收益展示尚未实现。

首版只在 BSC Mainnet（Chain ID `56`）启用。其他 EVM 链和 Solana 暂不显示“我的持仓”。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../design-previews/holdings/README.md`](../design-previews/holdings/README.md)

## 1. 目标与范围

核心目标是复用成功历史记录中已经保存的成交买入价，结合当前链上余额和现价展示轻量持仓分析。

首版口径：

| 项目 | 要求 |
| --- | --- |
| 记录时机 | 只在 receipt `success` 回调中记录 |
| `submitted` 阶段 | 持仓模块不记录、不缓存、不计算价格，也不创建中间状态 |
| 资产范围 | 只统计 ERC-20；Native 不记录、不展示、不参与汇总 |
| Wrapped Native | 按普通 ERC-20 处理 |
| 持仓数量 | 以当前链上余额为准 |
| 买入均价 | 只依据本浏览器记录到的成功买入计算 |
| 收益 | 仅作参考，不做严格会计或税务分析 |
| 数据范围 | 按链和钱包保存在当前浏览器 |

首版不实现：

- 历史交易、Transfer 日志或 receipt 日志回溯；
- 已实现收益、Gas 成本、税币实际到账、收益曲线、报表和导出；
- pending 持仓记录、页面关闭后的确认恢复、跨浏览器同步；
- Token Registry 和已导入代币以外的全链资产扫描。

页面在交易确认前关闭时，本次买入价可以不记录。

## 2. 界面与交互

### 2.1 辅助面板

在现有 Swap 辅助区域增加“Musk节目单 / 我的持仓”页签，BSC 以外不显示持仓页签。效果图
只参考布局，不实现其中的“收起”“查看完整分析”和独立分析页。

持仓面板显示：

- 总资产：具有当前价的 ERC-20 当前市值之和，并标明不含 Native；
- 参考浮盈亏：同时具有买入均价和当前价的持仓浮盈亏之和；
- 持仓列表：资产、合约地址、余额、市值、买入均价、当前价、参考浮盈亏、买入和卖出。

展示规则：

- 当前余额为零的代币不展示；
- Native 零地址不得成为持仓 key、展示地址或复制内容；
- 缺少买入均价或当前价时显示 `--`，不得按零计算；
- 汇总存在缺失价格时标记“部分统计”；
- 默认按有效市值降序，无价格项排在后面；
- 复用 `TokenAvatar`、`CopyIconButton`、`compactAddress()` 和现有响应式样式模式。

移动端改为逐币卡片，不新增页面级横向滚动或局部嵌套滚动。

### 2.2 买入和卖出

每行“买入”“卖出”只准备现有 Swap 表单：

- 买入：当前代币设为接收币；
- 卖出：当前代币设为支付币；
- 对手币继续使用现有 pair policy；
- 清空旧金额和报价，恢复 Exact Input 支付侧并滚动到 Swap 卡；
- 不自动填入 MAX、不提交交易、不请求钱包签名。

币对切换复用 `applySwapTokenPairSelection()`，只增加一个轻量的持仓币对解析函数，不复制
现有选币规则。

## 3. 本地数据与计算

### 3.1 存储

使用一个有界 localStorage key：

```text
w.evmHoldings.v1:<chainId>:<walletLowercase>
```

动态 key 必须登记到 `local-storage-evm-keys.ts` 并通过现有存储门禁。

```ts
interface EvmHoldingRecord {
  tokenAddress: `0x${string}`;
  symbol: string;
  decimals: number;
  averageBuyPriceUsd: string;
  updatedAt: number;
}

interface EvmHoldingsState {
  schemaVersion: 1;
  records: EvmHoldingRecord[];
  processedTxHashes: string[];
}
```

- token 地址以小写形式作为 key，展示时再转 EIP-55；
- Native 零地址禁止写入；
- 记录和交易哈希列表保持有界，避免 localStorage 无限增长；
- 存储失败不能影响 Swap，只让持仓买入价保持不可用；
- 交易历史清理不删除持仓数据。

### 3.2 成功后记录买入价

持仓 recorder 接在现有链上交易提示的 receipt `success` 回调或其紧邻逻辑中，不放进
`TxToastView` 渲染组件。

处理规则：

1. `submitted`、approval、未确认 batch、unknown、failed、reverted 和拒签不执行持仓逻辑。
2. `success` 后读取现有交易上下文中的输出代币、输出数量、当前钱包、recipient 和交易哈希。
3. 输出为 Native，或显式 custom recipient 存在且不是当前钱包时，不记录买入价。
4. 输出为 ERC-20 且本次成功历史记录取得 `buy` 成交价格时，使用该
   `executionPriceUsd` 更新均价；不得另取输出币当前现价冒充买入价。
5. 成交价格或必要交易信息不可用时跳过本次更新，不补历史价格，也不创建待恢复记录。
6. 使用交易哈希保证同一成功回调只处理一次。

现有交易提示在隐藏后仍会继续跟踪 receipt；持仓逻辑复用该生命周期。所有现有 EVM Swap
来源都接入各自已有的 success 边界，不新增另一套交易状态机。

首版不解析 receipt logs，也不根据税币实际到账修正输出数量。

### 3.3 买入均价

```text
新买入均价 =
  (买入前余额 × 原买入均价 + 本次输出数量 × 本次买入价)
  ÷ (买入前余额 + 本次输出数量)
```

- 没有原买入均价时，直接使用本次买入价；
- 买入前余额直接取 success 回调当下已有的余额状态，不为精确时点增加 submitted 快照；
- 已有均价但买入前余额或本次输出数量不可用时，不更新均价；
- 链上余额刷新为零时删除该代币的均价记录，下一次买入重新开始；
- 非正数或无法安全格式化的价格不写入。

已有外部余额但没有本地买入记录时，买入均价显示 `--`；后续首次成功买入以该笔买入价
建立参考均价，不回溯之前的成本。

### 3.4 转入和转出

转账不需要单独的记录器或历史：

- 转出或卖出只会降低当前链上余额，买入均价保持不变，相当于按持仓价卖出，已实现盈亏为 `0`；
- 转入只会增加当前链上余额，买入均价保持不变，相当于按持仓价买入；
- 没有本地买入均价的代币在转入后仍显示 `--`。

因此链上余额始终是持仓数量的事实源，本地只保存买入均价，不再维护一份跟踪数量，也不
计算余额差异或生成转账记录。

### 3.5 参考收益

```text
参考市值 = 当前余额 × 当前价
参考浮盈亏 = 当前余额 × (当前价 − 买入均价)
参考收益率 = (当前价 − 买入均价) ÷ 买入均价 × 100%
```

缺少当前价或买入均价时不计算对应结果。价格只用于展示，不进入 Swap 报价、滑点、授权、
calldata 或提交逻辑。

## 4. 数据来源与实现边界

候选代币只来自当前钱包已有的本地买入记录，以及 Token Registry/已导入代币中已有正余额
的 ERC-20。未注册、未导入且从未在 MuskSwap 买入的转入代币可以不自动出现。

实现继续复用：

- 现有余额缓存和交易后的强制余额刷新，不启动第二份整表扫描；
- `HandlerTokenPriceClient`、`getV2ChildTokenPrices()` 及其价格缓存和 in-flight 去重；
- `trade-execution-price.ts` 与 receipt success 后动态加载的
  `trade-execution-price-runtime.ts`，不复制成交方向和价格公式；
- 当前交易通知、receipt tracking 和 success 回调；
- 现有国际化、主题、地址、代币头像和 Swap 币对选择能力。

加载边界：

- 首版显式只允许 Chain ID `56`；
- 持仓面板和余额/现价控制器只在用户切换到“我的持仓”后加载；轻量 recorder、存储和均价
  计算只在 receipt success 时动态加载；
- 只在现有辅助区域增加最小页签接线，不为本功能重写榜单请求或 Swap 页面状态；
- 不新增依赖，不把价格、余额、viem 或 Multicall runtime 带入 SwapPage 静态闭包和首笔报价路径；
- 文案同步现有五种语言。

建议只新增两个边界：

- `src/ecosystems/evm/domains/holdings/`：存储、均价计算和 success recorder；
- `src/ecosystems/evm/features/swap/holdings/`：持仓面板、数据控制器和样式。

## 5. 实施顺序

现有历史成交价格能力是本计划的前置事实，不属于剩余实施项。后续顺序为：

1. 实现有界存储、交易哈希去重和买入均价纯函数。
2. 在现有 receipt success 边界接入 recorder。
3. 在现有辅助区域接入页签、持仓面板、余额/现价和买卖回填。
4. 补齐自动化测试、响应式验收和稳定文档。

## 6. 验收

必须覆盖：

- submitted 阶段持仓模块不写入、不缓存、不发起价格请求、不创建中间状态，success 后才
  调用 recorder；
- failed、reverted、unknown、approval 和拒签不记录；
- 相同交易哈希重复 success 不会重复更新均价；
- 第一笔和连续买入的均价计算正确；
- 转入、转出和部分卖出不改变均价，余额归零后清除均价；
- Native 完全排除，Wrapped Native 按 ERC-20 处理；
- 缺少价格或输出数量，以及连续买入时缺少余额，不产生虚假均价和收益；
- 切链、切钱包不串数据，custom recipient 不会给当前钱包记录买入价；
- 买入和卖出只更新 Swap 表单，不触发钱包；
- BSC 以外不显示持仓页签，移动端无横向溢出；
- 持仓 runtime 不进入首屏或首笔报价静态依赖。

实施完成后执行 `pnpm run check:full`、`pnpm run report:bundle` 和适用的首屏测量；结果通过后
再更新 `project-rules.md`、`project-status.md` 和 `frontend-reuse-guide.md`，并按项目规则删除
已完成计划。

界面提示：

> 买入均价和浮盈亏来自当前浏览器记录，仅供参考。历史交易、页面关闭期间确认的交易、
> 未识别代币、税币实际到账和链上手续费可能未计入。
