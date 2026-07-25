# Swap 精准授权与授权管理开发计划

更新时间：2026-07-25

状态：待执行。本文件只冻结产品行为、技术边界、实施步骤和验收标准；
当前代码仍保持 Swap 使用 `uint256.max` 授权，尚未实现精准授权开关、
授权矩阵查询或撤销授权交易。

依据：

- [`../project-rules.md`](../project-rules.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`../performance-budget.md`](../performance-budget.md)

## 1. 已冻结的产品决策

1. EVM Swap 设置弹层增加“精准授权”开关，默认开启。
2. 开启精准授权时，当前 allowance 必须落在“本次交易所需额度”到“所需额度
   上浮最多 10%”的单向安全区间内；低于所需额度或高于上限时，都以本次交易
   所需额度为目标重新授权。关闭时，额度不足的新授权以 `uint256.max` 为目标。
3. 精准模式不再只识别精确的 `uint256.max`：历史无限授权被代币消费后即使变成
   `uint256.max - 已使用额度`，只要高于 10% 上限，也必须在本次 Swap 前被所需
   额度覆盖。不得使用“很大的有限值”阈值猜测授权来源。
4. 设置开关本身不直接拉起钱包。存在有效交易上下文时，切换开关会使旧
   FinalQuote 和提交会话失效，并把 CTA 更新为对应的授权动作；没有有效金额时，
   在下一笔 Swap 构建 FinalQuote 时执行所选策略。
5. 设置弹层底部增加“授权管理”按钮。授权管理覆盖当前 EVM 链、当前钱包、
   选择代币弹层当前 Token Registry 与项目实际可能接收 ERC-20 allowance 的 spender。
6. 授权管理查询所有 token/spender 组合，但 UI 只展示 allowance 大于 `0` 的项。
   allowance 为 `0` 的未授权项不得渲染成列表项。
7. 查询失败是“未知”，不是“未授权”。失败项不作为授权记录显示，但页面必须
   汇总失败数量并提供重试，不能把失败静默解释为零额度。
8. 每条非零授权记录提供“撤销授权”按钮。撤销操作固定发送
   `approve(spender, 0)`，必须经过明确的二次确认和钱包签名。
9. 第一版不提供一键全部撤销或多个撤销的 EIP-5792 批量写入；每次只允许一个
   撤销交易进入钱包，避免用户无法核对一批不同 token/spender 的写入。
10. Swap 精准授权偏好不改变 Liquidity 当前的精准授权策略；授权管理仍可查看
    Swap 与 Liquidity 使用的全部项目 spender。
11. EIP-5792 需要调整授权时，把精准/无限授权调用直接放在 Swap 前组成一个原子批，
    整批只请求一次钱包确认，不拆成“先确认授权、复查、再确认 Swap”。
12. Swap 以新的模式感知 raw allowance 快照和派生决策完全替换旧 allowance
    readiness 缓存；不提供旧类型、旧函数或旧缓存数据的兼容层，调用方一次性迁移后
    删除旧模块及其 calldata 乐观 ready 行为。
13. 授权管理与选择代币弹层复用同一 Token Registry 加载管线和 fallback；common
    token、静态 token 和 custom token 都必须进入授权扫描，不增加独立的“列表是否
    完整”判断。

## 2. 当前实现基线

### 2.1 allowance 查询

- `domains/wallet/allowance.ts` 负责 ERC-20 `allowance(owner, spender)` 编解码。
- `domains/wallet/allowance-readiness.ts` 当前按
  `chainId/account/token/spender` 缓存 raw allowance，并对同 key in-flight 去重；该
  缓存以“额度是否足够”为主要目标，实施本计划时由新的模式感知授权快照缓存替换，
  不继续作为 Swap 授权决策来源。
- RouteFi 在选币、钱包和 selection readiness 完成后预载当前输入 token 对
  SwapExecutor 的 allowance。
- 当前金额变化只比较缓存 raw allowance，不重复上链读取。
- 当前 approve receipt 成功后会先把 calldata 金额乐观写入缓存，再尝试复查；
  新缓存不得继承该乐观 ready 行为。
- Native Token 使用零地址表达，不执行 ERC-20 allowance 查询。

### 2.2 授权构造和发送

- RouteFi `final-quote.ts` 当前在额度不足时授权 `uint256.max`。
- BSC FourMeme、Flap、OpenFour `internal-trade-plan.ts` 当前同样授权
  `uint256.max`。
- `approval-policy.ts` 已处理 Ethereum Mainnet USDT 的非零额度先清零策略。
- RouteFi 普通路径逐笔发送 approve 并等待 receipt；支持钱包可通过 EIP-5792
  发送 `[approve..., swap]`。
- 授权确认后重新构建 FinalQuote，防止旧报价 calldata 直接进入 Swap。
- PGP 的 approve 必须继续使用现有严格 legacy 交易发送器。

## 3. 授权模式模型

新增明确的业务类型，禁止用含义易反转的裸 boolean 在交易层传播：

```ts
export type SwapApprovalMode = 'exact' | 'unlimited';
```

用户偏好写入现有 `w.userPreferences.v2`：

```ts
swap: {
  approvalMode?: 'exact' | 'unlimited';
}
```

读取规则：

- 字段缺失：`exact`
- 值非法：`exact`
- Storage 不可用或解析失败：`exact`
- 设置开关开启：`exact`
- 设置开关关闭：`unlimited`

这是 schema v2 的向后兼容可选字段扩展，不创建独立 localStorage key，也不因增加
可选字段升级整个偏好 schema。

## 4. 授权计划计算

新增纯函数作为 RouteFi 与内盘 Swap 的唯一目标额度决策入口：

```ts
interface ResolveSwapApprovalPlanInput {
  chainId: number;
  token: Address;
  currentAllowance: bigint;
  requiredAmount: bigint;
  mode: SwapApprovalMode;
}

type SwapApprovalPlan =
  | {
      kind: 'none';
      approvalAmounts: readonly [];
    }
  | {
      kind: 'approve';
      targetAmount: bigint;
      approvalAmounts: readonly [bigint, ...bigint[]];
      reason: 'insufficient' | 'exceeds-precision-range';
    };
```

规则：

| 当前 allowance | 模式 | 结果 |
| ---: | --- | --- |
| `requiredAmount <= 0` | 任意 | 不生成授权 |
| `< requiredAmount` | `exact` | 授权 `requiredAmount` |
| `< requiredAmount` | `unlimited` | 授权 `uint256.max` |
| `requiredAmount <= allowance <= preciseUpperBound` | `exact` | 不新增授权 |
| `> preciseUpperBound` | `exact` | 强制覆盖为 `requiredAmount`，reason 为 `exceeds-precision-range` |
| `>= requiredAmount` | `unlimited` | 不新增授权 |
| Native Token | 任意 | 不生成授权 |

额外约束：

- `preciseUpperBound = min(uint256.max, requiredAmount + floor(requiredAmount / 10))`。
  10% 只允许向上偏差；任何低于 `requiredAmount` 的额度都不可执行。用除法后相加
  避免先乘 `110` 产生不必要的大整数边界，并对 `uint256.max` 饱和。
- ERC-20 `approve()` 是覆盖额度，不是增加额度；精准目标必须是完整
  `requiredAmount`，不能使用差额。
- Ethereum Mainnet USDT 当前额度非零且需要改变时，计划必须为
  `[0, targetAmount]`。
- 精准模式只依据当前额度是否落入 10% 安全区间决策，不需要也不允许猜测该额度
  最初来自无限授权还是有限授权。
- 如果用户关闭精准授权，但现有有限 allowance 已足够，不为了升级成无限额度而
  额外发交易；只有后续额度不足时才按 `uint256.max` 授权。

交易所需额度：

| Swap 类型 | `requiredAmount` |
| --- | ---: |
| RouteFi Exact Input | `params.amountIn` |
| RouteFi Exact Output | `quote.maxAmountIn` |
| FourMeme / Flap / OpenFour | `raw.inputAmount` |
| Native Wrap/Unwrap | 不适用 |

Exact Output 不得使用预计输入量代替 `maxAmountIn`，否则价格在用户允许范围内变化
时可能因 allowance 不足而失败。

## 5. 新授权快照缓存、交易状态与并发失效

### 5.1 替换旧 allowance readiness 缓存

Swap 不再使用现有 `allowance-readiness.ts` 的“ready allowance + approve calldata
乐观回写”模型，改为新的模式感知链上快照缓存。旧模块、导出类型和缓存函数不提供
compat adapter；所有调用方在同一阶段迁移后直接删除旧模块，不保留两套 Swap
allowance 缓存并行运行。

```ts
interface SwapAllowanceContext {
  chainId: number;
  account: Address;
  token: Address;
  spender: Address;
}

type SwapAllowanceSnapshot =
  | (SwapAllowanceContext & {
      status: 'ready';
      allowance: bigint;
      revision: number;
      observedAt: number;
    })
  | (SwapAllowanceContext & {
      status: 'stale';
      revision: number;
      invalidatedAt: number;
    })
  | (SwapAllowanceContext & {
      status: 'unknown';
      revision: number;
      reason: 'missing' | 'read-failed';
    });

interface SwapApprovalDecisionKey extends SwapAllowanceContext {
  snapshotRevision: number;
  mode: SwapApprovalMode;
  requiredAmount: bigint;
}
```

缓存规则：

1. 链上原始额度快照按 `chainId/account/token/spender` 唯一，并保留同 key in-flight
   去重；不得缓存简单的 `approved: boolean` 或“无限授权已就绪”结论。
2. `mode` 和 `requiredAmount` 不写入原始额度快照，而是进入派生授权决策 key；金额
   或模式变化时基于同一个 raw allowance 重新运行第 4 节纯策略。
3. 只有 `status === 'ready'` 的分支包含 `allowance`；`stale/unknown` 不保留可被
   误用的历史额度，均不得生成授权计划。调用方必须先完成类型收窄，不能用默认 `0n`
   绕过未知状态。
4. `SwapApprovalDecisionKey` 必须包含完整链、账户、token、spender 上下文，不能只用
   局部 revision 作为全局 key，避免不同授权对象的 revision 数字相同而碰撞。
5. 选币、钱包和 spender 稳定后允许预载额度，用于提前生成 CTA；但每个新的
   `SubmitAttempt` 在构建最终授权计划前必须强制刷新一次当前链真实 allowance，
   本次 attempt 内复用该 revision，避免陈旧无限授权缓存绕过精准模式。
6. 强制刷新开始前先递增 revision 并将 ready 变为 stale，成功后再以同一请求世代
   写入新 ready revision；每次状态失效或新读取都必须推进 revision，迟到请求不得
   覆盖更新后的状态。
7. 强制刷新失败时写入 `unknown` 并阻止提交，提供重试；不得回退到旧 raw 值继续
   构造授权或 Swap。
8. 普通 approve receipt 成功后不以 calldata 目标值乐观写 ready，必须真实复查后
   产生新 revision。Swap 或 EIP-5792 batch 提交后立即将对应快照标记 stale，终态
   成功后后台刷新实际剩余额度。
9. 缓存只存在于当前应用会话，不持久化到 localStorage；chain/account 变化清除旧
   上下文可操作快照，迟到结果通过 revision/request id 隔离。
10. 授权管理的全量矩阵继续使用独立会话状态，只在单项撤销真实复查完成后为对应
    context 写入新的 `SwapAllowanceSnapshot` revision；不得把整张矩阵写入 Swap
    单笔交易授权快照缓存。

### 5.2 模式进入交易上下文

`approvalMode` 必须进入下列上下文：

1. `BuildFinalQuoteForSourceInput`
2. RouteFi 和内盘 FinalQuote builder options
3. `SwapRefreshEffectInput`
4. `UseSwapSubmitInput`
5. readiness precheck key
6. `SubmitAttempt` intent key

切换精准授权时：

- 清空当前 `finalQuote`
- 清空 `readinessPrecheckKeyRef`
- 清空 `readinessPrecheckReadyKey`
- 重新运行 allowance/FinalQuote 预检
- 旧模式异步结果即使稍后返回也不得写回
- 不清空 raw allowance 缓存，因为设置变化没有改变链上 allowance

开关禁用阶段：

- `waitingDependencies`
- `buildingTransaction`
- `approving`
- `approvalPending`
- `batchSubmitting`
- `swapSubmitting`

`approveReady` 和 `swapReady` 阶段允许切换，但必须先废弃原 FinalQuote 和旧
SubmitAttempt，再按新模式重新生成 CTA。

### 5.3 普通授权与 EIP-5792

普通顺序授权：

- approve receipt 成功后必须重新读取真实 allowance，并按最新 `requiredAmount`
  与 10% 安全区间复核。
- 真实 allowance 落在安全区间内后刷新 executable quote，才允许进入 Swap。
- 真实 allowance 低于所需额度、高于 10% 上限或 Exact Output 新
  `maxAmountIn` 已变化时，重新生成授权计划并回到 `approveReady`；不得静默扩大
  额度或发送不满足当前计划的 Swap。
- 复查失败进入明确的 allowance unknown/可重试状态，不得把 approve calldata
  中的目标额度乐观写成 ready。
- 每个 SubmitAttempt 最多拉起一次普通授权签名；复查后仍需授权时必须等待用户再次
  点击，不得自动循环唤起钱包。

EIP-5792 原子批量授权：

- 最终 SubmitAttempt 强制刷新真实 allowance 并按冻结的
  `mode + requiredAmount + snapshotRevision` 生成计划。
- 精准模式需要覆盖额度时，直接提交
  `[approve(requiredAmount), swap]`；Ethereum Mainnet USDT 等需要清零的代币提交
  `[approve(0), approve(requiredAmount), swap]`。
- 无限模式额度不足时提交 `[approve(uint256.max), swap]`，需要清零时同样把
  `approve(0)` 放在目标授权前。
- 整个调用序列只触发一次 EIP-5792 钱包确认，不在 approve 与 swap 之间增加第二次
  用户确认或链上额度读取；批量调用必须保持上述顺序并要求 atomic capability。
- batch 终态成功后把旧快照标记 stale 并真实读取剩余 allowance，用于下一次交易
  和授权管理展示；该复查不作为已经原子执行完成的 Swap 前置门禁。
- batch 失败、非原子结果或任一 receipt reverted 时不得把目标授权额度写入缓存。

## 6. 设置弹层接入

EVM `SwapSettingsDialog` 增加可选的 `preciseApprovalSetting`，并映射到共享
`SwapSettingsDialogView` 的通用设置行：

- 标题：精准授权
- 开关默认：开启
- 开启说明：授权额度最多比本次交易所需额度高 10%，超出时会重新精准授权
- 关闭说明：额度不足时授权最大额度，减少后续重复授权
- 风险说明：关闭精准授权会扩大 spender 可使用的代币额度

共享 View 只接收显示状态和回调，不导入 EVM allowance、钱包或 Profile。
Solana 调用方不传该配置，因此不显示精准授权和授权管理。

设置弹层底部增加独立全宽次级按钮“授权管理”。未连接 EVM 钱包时按钮禁用并显示
“连接钱包后查看”；已连接时：

1. 关闭设置弹层。
2. 动态加载并打开 `ApprovalManagementDialog`。
3. 关闭管理弹层后按入口来源返回设置弹层。

不得同时叠加两个 `BaseDialog`，避免焦点、滚动锁、移动端 visual viewport 与
背景点击处理冲突。

## 7. Approval Spender Registry

新增当前链授权 spender 注册表：

```ts
type ApprovalSpenderRole = {
  scope: 'swap' | 'liquidity';
  kind:
    | 'routefi-swap-executor'
    | 'internal-swap'
    | 'liquidity-v2-router'
    | 'liquidity-v3-position-manager';
  label: string;
};

interface ApprovalSpenderDescriptor {
  chainId: number;
  address: Address;
  roles: readonly ApprovalSpenderRole[];
}
```

来源：

- 当前链 RouteFi Profile 的 `SwapExecutor`
- BSC 已启用的 FourMeme、Flap、OpenFour 交易合约
- 当前链已启用 Liquidity Profile 中 V2 Router
- 当前链已启用 Liquidity Profile 中 V3 Position Manager

明确排除：

- QuoteEngine
- Handler
- Factory
- Pool
- Multicall3
- RPC endpoint
- 只读 Oracle、Sequencer 和风险数据源

注册表加载时通过 viem `getAddress()` 校验并生成 EIP-55 checksum 展示地址，再以
`chainId + lowercase(address)` 作为唯一 key；同一地址承担多个项目角色时合并进
`roles`，不产生重复 allowance 查询。scope 筛选使用 `roles.some()`，不能因去重
丢失某个角色。只纳入 `enabled === true` 的 Liquidity DEX 配置。授权管理 runtime
在弹层打开后动态加载需要的当前链 Profile，不得把六条链全部 spender 地址带回 App
或 Swap 首屏静态闭包。

扫描前对本轮去重后的项目 spender 批量验证当前链 runtime bytecode。成功读取且
bytecode 为 `0x` 才判定为配置异常并排除；成功读取且非空才进入矩阵；RPC 超时、
限流或网络失败必须归类为 unknown，计入失败摘要并允许重试，不能伪装成配置异常或
无授权。不得仅凭地址格式或 Registry 成员身份认为合约仍有效。

后续新增任何会成为 ERC-20 `approve()` 第二参数的项目合约时，必须同步加入注册表
和完整性测试。交易构造器与授权管理不得长期维护两份互相漂移的 spender 地址。

## 8. Token 范围

授权管理直接复用选择代币弹层当前使用的 Token Registry 加载管线：

- common tokens
- 已加载并校验的远程静态 token list
- 用户导入的 custom tokens
- 按 `chainId + address` 去重
- 排除 Native Token 零地址
- 保留 wrapped native ERC-20

管理 runtime 不另外定义“完整列表”判断或来源状态，也不维护第二套 token loader。
打开弹层时复用选择代币弹层的现有加载顺序：

1. `initialTokenList(chainId)` 提供 common + custom；common token 必须全部参与授权
   扫描，不能只扫描远程列表或当前选中的交易对。
2. 动态调用 `loadSwapTokenList(chainId)` 合并已校验的缓存静态列表。
3. 按选择代币弹层相同规则调用 `refreshSwapTokenList(chainId, signal)` 刷新远程
   列表，并继续通过 `buildTokenRegistry()` 合并 custom token。
4. 按 `chainId + lowercase(address)` 去重并排除 Native Token 零地址，保留 wrapped
   native ERC-20。

授权管理采用与选择代币弹层一致的非阻塞加载行为：

1. common/custom 与缓存 registry 返回后立即冻结基础 token snapshot 并开始第一轮
   allowance 扫描，不等待远程刷新，因此 common token 不受远程请求延迟影响。
2. `refreshSwapTokenList()` 在后台运行；失败时保留当前结果且不额外显示“列表不完整”
   警告。
3. 远程刷新成功且 registry 发生变化时递增 token snapshot revision：删除已不在新
   registry 的结果，更新相同地址的 metadata，只为新增 token 调度
   `新增 token × 当前 spender` 查询；已完成且上下文未变化的相同矩阵 key 继续复用，
   不重复扫描整张矩阵。
4. account、chainId 或 spender snapshot 变化仍使全部旧结果失效，不能使用上述增量
   复用；手动刷新则强制重新读取当前 registry 的全部矩阵。

## 9. allowance 批量读取

查询矩阵为：

```text
ERC-20 token 数量 × 去重后的 spender 数量
```

每个 item 复用现有：

- `encodeErc20AllowanceCall(owner, spender)`
- `decodeErc20AllowanceResult(returnData)`
- Multicall3 `aggregate3`

执行约束：

1. 授权管理使用独立动态 runtime 和独立批处理，不调用
   `queueReadMulticall()`，避免大量管理查询与 Swap 热路径的 16ms 队列合并。
2. 初始每批最多 150 个 allowance item，同时最多执行 2 批。
3. 每个子调用使用 `allowFailure: true`。
4. 顶层 aggregate 因 RPC payload、Gas Cap、超时或网关限制失败时，将该批二分重试，
   直到单项；单项仍失败则记为 unknown。
5. 查询进度按已完成 item/总 item 展示。
6. chainId、account 或 spender snapshot 改变时递增 matrix request id，全部迟到
   结果不得写回新页面。仅 token registry revision 变化时按 token address 做差量
   reconcile：保留新 registry 中相同 matrix key 的结果与 in-flight 请求，移除已
   删除 token 的结果/任务，只为新增 token 创建查询。
7. 关闭弹层后无需强行中止不支持 AbortSignal 的 provider 请求，但必须让结果失效。
8. 全量扫描结果保存在弹层会话状态，不把全部矩阵写入新的
   `SwapAllowanceSnapshot` 缓存，避免几千到几万条管理记录污染 Swap 单笔交易使用的
   授权快照。
9. 关闭弹层、切换 chain/account 或替换 spender snapshot 后，必须停止调度尚未开始
   的批次和二分子任务；只允许已经 in-flight 且无法取消的 provider 请求自然结束。
   token registry 的后台增量 reconcile 按第 6 条处理，不取消仍属于新 registry 的
   相同 key。
10. 二分重试同样检查 cancellation/request id；限流、超时和网关错误使用有上限的
    退避，不允许无界递归或立即重试放大 RPC 压力。

live chain/account 与扫描快照不一致时，页面立即进入 context stale 状态，取消尚未
提交的确认、禁用全部撤销按钮、清空旧钱包可操作记录并停止调度旧任务；新上下文受
支持且钱包仍连接时自动按新快照重新扫描，否则关闭管理弹层。`walletPending` 已发出的
钱包请求无法强制取消，其返回结果只能绑定原冻结快照，不得写入新上下文；已取得 tx
hash 的撤销继续按原 `chainId/account/token/spender` 进入 pending 恢复和交易历史。
不得在当前钱包下继续展示上一钱包或网络的授权记录。

## 10. 授权管理 UI

### 10.1 加载和空状态

- 加载时展示进度和当前链，不预渲染未授权占位行。
- 扫描过程中可渐进显示已经确认 allowance `> 0` 的记录。
- 扫描完成且非零记录为零时显示“当前钱包没有对本项目授权的代币”。
- allowance `0` 的 token/spender 组合永远不渲染。
- 失败组合不渲染为授权记录；页面顶部显示“有 N 项授权状态查询失败”及“重试失败项”。
- 不能用空列表同时表达“没有授权”和“全部查询失败”。

### 10.2 非零授权列表

每项展示：

- Token 图标、symbol、名称和缩略地址
- spender 的全部角色、名称、缩略地址、复制入口；同地址多角色不得丢失
- 格式化 allowance
- `allowance === uint256.max` 时显示“无限授权”
- 其他正值显示“有限额度”
- “撤销授权”按钮

列表默认按以下顺序排序：

1. 无限授权
2. 至少包含一个 Swap role 的 spender
3. 仅包含 Liquidity role 的 spender
4. Token symbol
5. spender label

提供 token 搜索、Swap/Liquidity scope 筛选和手动刷新；scope 筛选按
`roles.some((role) => role.scope === selectedScope)` 判断。因为零 allowance 不显示，
不再提供“未授权”或“全部代币”筛选。使用客户端分页，每页 20～50 条，不引入新的
虚拟列表依赖。

移动端使用紧凑卡片，地址和按钮不得造成横向溢出；桌面端可使用表格。两端都必须
清晰显示 token 与 spender 的对应关系，不能只显示 symbol 和协议名。

## 11. 撤销授权交易

### 11.1 用户确认

点击“撤销授权”先打开确认层，展示冻结快照：

- 当前网络
- 当前钱包
- Token 名称、地址和当前 allowance
- spender 名称、角色和完整地址
- 明确说明将发送 `approve(spender, 0)`，需要链上 Gas

只有用户点击“确认撤销”后才允许请求钱包。取消确认不得产生 RPC 写入或修改本地
allowance。

### 11.2 发送前门禁

发送前重新检查：

1. 钱包仍连接。
2. 钱包 chainId 与页面当前链一致。
3. account、token、spender 与确认快照一致。
4. spender 仍存在于当前链 Approval Spender Registry。
5. token 与 spender 必须重新通过 viem `getAddress()` 校验，确认层显示完整 EIP-55
   checksum 地址，且当前链 runtime bytecode 均非空。
6. 重新读取目标 allowance；如果已为 `0`，直接移除列表项，不发送交易。
7. 如果新 allowance 与确认快照不同但仍大于 `0`，更新确认层并要求用户基于新额度
   再次确认，不得使用旧快照直接发送。

重新读取是用户明确发起撤销后的安全检查，不受 Swap 点击路径“不得补发 allowance
读取”的限制；两者属于不同功能和事务边界。

### 11.3 交易构造和 Gas

撤销 calldata 固定为：

```solidity
approve(spender, 0)
```

新增窄用途钱包方法，例如：

```ts
submitErc20ApprovalAmount({
  wallet,
  token,
  spender,
  amount: 0n,
  gasOverrides,
})
```

该方法复用现有交易发送基础设施，不通过伪造 `FinalQuote` 调用 Swap
`submitApproveTx()`。

- 非 legacy 链沿用当前钱包 client、Gas override 和 hash 规范化。
- PGP 必须沿用 `sendLegacyWalletTransaction()`，补齐 gasPrice、120% gas buffer、
  `chainId=0xd21cd`、`type=0x0` 和 TokenPocket legacy gas 兼容字段。
- 默认 Gas 在确认发送前刷新；固定档使用用户当前选择且不得静默抬高。
- 不使用 EIP-5792 合并多条撤销。

### 11.4 状态和最终一致性

每次只允许一个撤销交易 in-flight：

1. `confirming`：显示确认层。
2. `walletPending`：等待用户签名。
3. `submitted`：已有 tx hash，按钮显示等待确认。
4. `confirmed`：receipt 成功。
5. `failed`：拒签、revert 或提交失败。
6. `unknown`：已提交但暂时无法获得终态。

receipt 成功后必须真实复查该 token/spender allowance：

- 复查为 `0`：从列表移除，更新 Swap allowance readiness 缓存，并发送成功通知。
- 复查仍大于 `0`：保留记录，提示“撤销交易已确认，但链上额度仍非零”。
- 复查失败：保留记录并标为待刷新；不得因为 calldata 写了 `0` 就假定撤销成功。
- receipt reverted：保留原记录和额度。
- 用户拒签：恢复可操作状态，不产生失败授权缓存。

撤销提交后写入交易通知和现有交易历史，类型沿用 `approve`，标题使用“撤销授权”；
不得把撤销记录显示为 Swap 成交。

### 11.5 待确认恢复

新增轻量 pending revoke 记录，按
`chainId/account/token/spender` 唯一，至少保存 tx hash 和创建时间：

- 复用或抽取现有 pending submission 的版本化 storage、结构校验、地址/tx hash
  格式校验、容量上限、TTL 和 storage failure 处理模式，不接收任意 JSON 为有效记录。
- 弹层重新打开时恢复 receipt 检查。
- 同 key 存在未决撤销时禁止再次提交。
- 明确成功、revert 或超过既有交易恢复期限后清理。
- 存储中不得保存 RPC URL、完整错误对象、私钥、签名或原始钱包请求。

## 12. 新授权快照缓存同步

授权管理全量扫描使用独立会话状态；以下事件只驱动第 5.1 节的新 Swap 授权快照缓存，
不再调用旧 `allowance-readiness.ts`：

- 普通 approve receipt 成功：强制真实复查并以新 revision 写入 raw allowance。
- EIP-5792 batch 或 Swap 提交：立即标记 stale；终态后后台真实刷新剩余额度。
- 撤销 receipt 成功且链上复查为 `0`：为对应
  `chain/account/token/spender` 写入新的链上快照 revision，raw allowance 为 `0`。
- 撤销 receipt 未确认或复查失败：保持 stale/unknown，不写乐观 `0`。
- 外部钱包或其他站点改变 allowance：下一次 SubmitAttempt 强制刷新，因此不能沿用
  旧快照完成最终提交；授权管理手动刷新同样重新读取。

## 13. 预期文件范围

新增候选：

```text
src/ecosystems/evm/domains/wallet/swap-approval-mode.ts
src/ecosystems/evm/domains/wallet/swap-allowance-snapshot.ts
src/ecosystems/evm/domains/wallet/approval-spender-registry.ts
src/ecosystems/evm/features/swap/approval-management/ApprovalManagementDialog.tsx
src/ecosystems/evm/features/swap/approval-management/approval-management-runtime.ts
src/ecosystems/evm/features/swap/approval-management/approval-revoke-runtime.ts
src/ecosystems/evm/features/swap/approval-management/pending-approval-revocations.ts
tests/unit/swap-approval-mode.test.ts
tests/unit/swap-allowance-snapshot.test.ts
tests/unit/approval-spender-registry.test.ts
tests/unit/approval-management-runtime.test.ts
tests/unit/approval-revoke-runtime.test.ts
```

主要修改：

```text
src/shared/preferences/user-preferences.ts
src/shared/components/swap/SwapSettingsDialogView.tsx
src/ecosystems/evm/components/SwapSettingsDialog.tsx
src/ecosystems/evm/domains/wallet/approval-policy.ts
src/ecosystems/evm/domains/wallet/allowance.ts
src/ecosystems/evm/domains/wallet/allowance-readiness.ts（不兼容迁移，完成后删除）
src/ecosystems/evm/domains/wallet/transactions.ts
src/ecosystems/evm/domains/routefi/onchain/final-quote.ts
src/ecosystems/evm/domains/quotes/internal/internal-trade-plan.ts
src/ecosystems/evm/features/swap/modes/fourmeme/fourmeme-mode.ts
src/ecosystems/evm/features/swap/modes/flap/flap-mode.ts
src/ecosystems/evm/features/swap/modes/openfour/openfour-mode.ts
src/ecosystems/evm/features/swap/page/allowance-preload-runtime.ts
src/ecosystems/evm/features/swap/page/routefi-submit-tracking-runtime.ts
src/ecosystems/evm/features/swap/page/swap-allowance-readiness.ts
src/ecosystems/evm/features/swap/page/swap-internal-allowance.ts
src/ecosystems/evm/features/swap/page/swap-final-quote-runtime.ts
src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts
src/ecosystems/evm/features/swap/page/swap-routefi-submit-runtime.ts
src/ecosystems/evm/features/swap/page/swap-standard-submit-runtime.ts
src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts
src/ecosystems/evm/features/swap/page/SwapPage.tsx
src/ecosystems/evm/features/swap/tx/swap-submit-attempt.ts
tests/unit/allowance-readiness.test.ts（删除，由新快照测试替代）
tests/unit/internal-trade-plan.test.ts
tests/unit/routefi-onchain-final-quote.test.ts
tests/unit/routefi-batch-submit.test.ts
tests/unit/swap-allowance-readiness.test.ts
tests/unit/swap-page.test.tsx
tests/unit/swap-submit-runtime.test.ts
tests/unit/transactions.test.ts
tests/unit/use-routefi-submit-tracking.test.tsx
src/shared/i18n/locales/zh-CN-*.ts
src/shared/i18n/locales/zh-TW-*.ts
src/styles/dialog-extras.css
```

实际执行时以复用现有模块和最小 diff 为准；如果不需要某个候选文件，不为匹配计划而
创建空 wrapper 或透传入口。

## 14. 实施阶段

### Phase 1：偏好与纯策略

- [ ] 增加 `SwapApprovalMode`、默认值、读取和持久化。
- [ ] 扩展 `UserPreferences.swap`，不升级 schema。
- [ ] 实现授权计划纯函数。
- [ ] 覆盖不足、10% 边界、超额覆盖、历史 max-minus-spent、Native 和 Ethereum
      USDT 清零矩阵。

### Phase 2：Swap FinalQuote 接入

- [ ] RouteFi Exact Input/Output 接入授权模式。
- [ ] FourMeme、Flap、OpenFour 接入同一策略。
- [ ] 模式进入 CTA 预检、SubmitAttempt 和最终提交上下文。
- [ ] 以严格判别联合的 raw allowance 快照缓存替换旧 readiness 缓存；不实现兼容层，
      一次性迁移全部调用方后删除旧模块、旧类型、旧测试及 calldata 乐观回写路径。
- [ ] 将无缓存语义的 allowance 编解码和 `buildAllowanceReadItem()` 纯读取能力迁入
      `allowance.ts`，内部盘初始化聚合结果写入新 snapshot revision。
- [ ] 切换时废弃旧 FinalQuote 和异步结果。
- [ ] 每个 SubmitAttempt 强制刷新一次真实 allowance，再生成最终授权计划。
- [ ] 验证普通授权的 receipt 后复查与重新报价。
- [ ] 验证 EIP-5792 按 `[reset?, target approve, swap]` 一次确认、原子有序提交，
      不增加授权后的中间确认。

### Phase 3：设置 UI

- [ ] 增加默认开启的精准授权开关和风险说明。
- [ ] 增加底部“授权管理”按钮。
- [ ] 写入简中、繁中和英文 key。
- [ ] 覆盖禁用态、焦点、ARIA、旧移动浏览器和 visual viewport。

### Phase 4：spender 注册表与批量读取

- [ ] 从当前链动态 Profile 构建按地址去重、可保留多角色的 spender 注册表。
- [ ] 复用选择代币弹层的 common/custom、缓存静态和后台远程刷新管线；基础 registry
      就绪即扫描，远程新增 token 仅增量查询新增矩阵 key。
- [ ] 确保 common token 全部参与扫描。
- [ ] 批量校验 spender runtime bytecode，区分无 bytecode 与 RPC unknown。
- [ ] 实现 150 item 分批、并发 2、allowFailure、顶层失败二分重试。
- [ ] 实现进度、失败汇总、request id、退避、停止未开始任务和迟到结果隔离。
- [ ] 只输出非零 allowance 记录。

### Phase 5：授权管理 UI

- [ ] 实现动态加载的独立管理弹层。
- [ ] 实现非零列表、无限/有限标签、搜索、scope 筛选和分页。
- [ ] 实现查询失败摘要、失败项重试和真实空状态。
- [ ] 桌面、移动、深浅主题及无横向溢出通过。

### Phase 6：撤销授权

- [ ] 实现逐项确认层和冻结上下文。
- [ ] 实现发送前 allowance、地址、bytecode 与 spender 白名单复核；额度变化时重新确认。
- [ ] 新增窄用途 approve amount 发送方法并支持 PGP legacy。
- [ ] 实现交易通知、历史、receipt、真实 allowance 复查。
- [ ] 实现 pending revoke 恢复和同 key 防重复。
- [ ] 只有复查为零才移除记录。

### Phase 7：文档、回归与提交

- [ ] 更新 `project-rules.md` 的授权模式、覆盖和撤销边界。
- [ ] 更新 `frontend-reuse-guide.md` 的模块入口和复用规则。
- [ ] 更新 `routefi-onchain-integration.md` 的 Exact Input/Output 授权规则。
- [ ] 更新 `project-status.md` 和最新 `performance-budget.md`。
- [ ] 删除本计划文件；最终行为归入当前有效文档。
- [ ] 按可回滚范围拆分 Git 提交。

## 15. 自动化测试矩阵

### 15.1 授权策略

- 默认偏好为 `exact`。
- 存储 `exact/unlimited` 往返和非法值回退。
- allowance 不足时精准/无限目标正确。
- 精准模式下 allowance 等于 `requiredAmount`、位于 10% 上边界时不重复授权。
- 精准模式下 allowance 高于 10% 上限、`uint256.max` 和
  `uint256.max - 已使用额度` 均生成覆盖授权。
- 10% 使用单向整数边界，低于 requiredAmount 永远不能通过。
- Ethereum USDT 生成 `[0, target]`。
- Native Token 永远不生成 approve。
- Exact Output 使用 `maxAmountIn`。

### 15.2 状态机与提交

- 模式切换使授权决策和 SubmitAttempt key 变化。
- 旧 FinalQuote/迟到 Promise 不回写。
- 新 SubmitAttempt 强制刷新真实 allowance，旧 snapshot revision 不得用于最终提交。
- 金额或模式变化基于 raw allowance 重新计算，不复用旧的 approved boolean。
- `stale/unknown` snapshot 不含 allowance，在类型和运行时均不能生成授权计划，
  不能回退为 `0n`。
- 不同 chain/account/token/spender 即使 revision 相同也不会产生 decision key 碰撞。
- 同 key 并发读取去重，旧 request/revision 的迟到结果不覆盖新快照。
- 旧 `allowance-readiness` 导出和测试全部移除，源码及测试不存在旧模块 import。
- 普通 approve receipt 后真实复查、授权后重建正确。
- EIP-5792 精准模式按 `[approve(requiredAmount), swap]` 一次确认并保持原子顺序。
- EIP-5792 USDT 清零模式按 `[approve(0), approve(requiredAmount), swap]` 一次确认
  并保持原子顺序。
- EIP-5792 batch 失败不得乐观写入目标 allowance，成功后快照 stale 并后台刷新。
- 普通顺序授权的 Exact Output 授权后报价提高时重新要求授权；EIP-5792 使用提交前
  冻结的最终 `maxAmountIn` 构造精准授权与 Swap 原子批。
- 普通精准 approve receipt success 后真实复查失败、额度不足或超出 10% 时不得
  进入 Swap。
- 普通路径中返回 `false` 但 receipt success 的非标准 approve 不得被乐观视为成功。
- PGP approve 保持完整 legacy fee shape。
- Liquidity 授权行为不受影响。

### 15.3 授权扫描

- Native Token 被排除。
- 授权管理与选择代币弹层使用同一 Token Registry 加载结果。
- common token、缓存/远程静态 token 和 custom token 均参与扫描并正确去重。
- 静态列表加载失败时沿用选择代币弹层的 common/custom fallback。
- common/custom 或缓存 registry 就绪后立即开始扫描，不等待后台远程刷新。
- 远程 registry 新增 token 时仅查询新增 token/spender key，删除项从结果移除，相同
  key 不重复读取。
- account、chain 或 spender 变化时禁止跨上下文复用增量扫描结果。
- spender 类型齐全、地址去重、角色合并且不包含禁止对象。
- spender bytecode 缺失时不进入矩阵并显示配置异常。
- spender bytecode RPC 查询失败时记为 unknown 并可重试，不误报配置异常。
- 分批大小与并发上限正确。
- 子项失败不影响其他结果。
- 顶层失败按二分递归降级。
- chain/account 切换后旧结果不回写。
- chain/account 切换后旧记录立即不可操作，未开始批次停止调度。
- 关闭弹层后不再调度新批次或二分子任务。
- allowance `0` 不出现在 UI model。
- 查询失败不被归类为零授权。

### 15.4 撤销授权

- 确认前不发交易。
- spender 不在 Registry 时拒绝发送。
- token/spender 地址或 bytecode 无效时拒绝发送。
- 发送前 allowance 已为零时不拉起钱包。
- 发送前 allowance 变为另一个非零值时更新快照并重新确认。
- calldata 精确为 `approve(spender, 0)`。
- 用户拒签、receipt reverted、receipt unknown 和成功路径。
- receipt 成功但 allowance 仍非零时保留记录。
- 复查失败时不乐观移除记录。
- 复查为零后移除记录，并为对应 `chainId/account/token/spender` 写入新的
  `status: 'ready'`、`allowance: 0n` snapshot revision。
- pending revoke 恢复和同 key 防重复。

### 15.5 UI 与加载

- 设置开关默认开启。
- 无钱包时管理按钮禁用。
- 只展示非零记录。
- 每条记录存在可访问的“撤销授权”按钮。
- 空状态、失败摘要、分页、搜索和 scope 筛选。
- 管理和撤销 runtime 不进入 App/EvmShell/SwapPage 静态首屏闭包。
- 移动端无横向溢出，Dialog 锁滚动和焦点恢复正常。

## 16. 验证命令与浏览器矩阵

执行：

```bash
pnpm run lint
pnpm run test:unit
pnpm run check:i18n
pnpm run build
pnpm run report:bundle
pnpm run check
pnpm run test:e2e
```

Control Chrome / Playwright 至少覆盖：

- BSC、Ethereum、PGP 各一个钱包连接场景。
- 精准开关默认开启、刷新后保持。
- 已有额度高于精准模式 10% 上限（包括 max 与 max-minus-spent）时，CTA 重新进入
  精准授权。
- EIP-5792 精准授权与 Swap 只出现一次钱包确认，调用顺序为
  `[reset?, approve(requiredAmount), swap]`。
- 授权管理只显示非零记录。
- 部分 Multicall item 失败时失败摘要和其余记录正常。
- 单项撤销拒签、提交、确认和从列表移除。
- PGP TokenPocket 撤销请求保持 legacy Type-0。
- 设置弹层与管理弹层往返、移动端滚动、深浅主题和控制台。

真实主网撤销会改变用户资产授权状态，自动化只能使用 mock provider、只读
`eth_call` 或用户明确提供的测试账户。任何真实撤销交易必须再次确认完整 chain、
account、token、spender 和当前 allowance。

## 17. 性能预算

- 设置弹层本身只增加轻量开关和按钮。
- `ApprovalManagementDialog`、spender Profile、矩阵构建、Multicall 解码、撤销和
  pending 恢复必须从点击“授权管理”后动态加载。
- 未打开授权管理时不得加载 Liquidity Profile、内盘 spender、批量扫描 runtime 或
  撤销交易代码。
- 不允许授权扫描进入首屏 delayed idle 任务。
- 构建后必须重新记录 App、EvmShell、SwapPage 静态闭包与小 chunk 数；若新增碎片
  无法带来加载隔离，应合并为单一 approval-management feature chunk。

## 18. 建议提交拆分

1. `feat: add swap approval mode policy`
2. `feat: apply precise approval to swap submissions`
3. `feat: add approval management allowance scan`
4. `feat: add approval revoke flow`
5. `test: cover swap approval management`
6. `docs: document approval policy and management`

不得把真实授权或撤销交易、发布 ZIP、Tag 或远程推送混入开发提交。

## 19. 完成定义

本计划完成必须同时满足：

- 精准授权开关默认开启并稳定持久化。
- 精准模式只接受
  `[requiredAmount, min(uint256.max, requiredAmount + floor(requiredAmount / 10))]`
  的单向安全区间；低于所需额度或高于 10% 上限（包括 max 与 max-minus-spent）时，
  在下一笔有效 Swap 前被 `requiredAmount` 显式覆盖。
- 旧 allowance readiness 和 calldata 乐观 ready 缓存已退出 Swap 路径；新的 raw
  allowance 快照按 revision、模式和所需额度生成决策，每个 SubmitAttempt 最终构建
  前强制刷新真实额度。
- 新快照使用严格判别联合，只有 ready 分支可参与决策；decision key 包含完整
  chain/account/token/spender 上下文。旧模块、旧类型和兼容层均不存在。
- 普通精准授权 receipt success 后必须以真实 allowance 复查放行，不能用 calldata
  乐观值继续 Swap。
- EIP-5792 依据 SubmitAttempt 的真实额度快照，把 `[reset?, 精准/无限授权, swap]`
  作为一个原子批量请求，仅进行一次钱包确认；终态后真实刷新剩余额度。
- RouteFi、Exact Output、BSC 内盘、普通授权和 EIP-5792 使用同一模式与额度快照模型。
- 授权管理复用选择代币弹层的 Token Registry 管线，common、缓存/远程静态和 custom
  token 均参与扫描；基础 registry 非阻塞启动查询，远程新增 token 使用增量矩阵，
  并覆盖项目全部 bytecode 有效的合法 spender。
- allowance 为零的项目不显示，失败项不被误判为未授权。
- 每个非零项目均可经二次确认发送 `approve(spender, 0)`。
- 只有 receipt 成功且真实复查为零后才从 UI 移除。
- 链、账户、token、spender、pending transaction 和迟到结果全部隔离。
- 上下文失效或弹层关闭后不再调度新扫描任务，旧上下文记录不可操作。
- PGP legacy、Ethereum USDT 清零和 Liquidity 既有行为不回归。
- lint、单测、i18n、TypeScript、构建、Bundle、首屏门禁、E2E 和浏览器验收通过。
- `rg "wallet/allowance-readiness" src tests` 无结果，确认旧缓存调用链和测试
  已完成不兼容迁移。
- 最终规则已归入当前有效文档，本计划文件按文档治理规则删除。
