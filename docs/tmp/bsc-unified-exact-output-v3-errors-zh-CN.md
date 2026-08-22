# BSC 统一 Exact Input / Exact Output V3 错误说明

状态：`DARK_DEPLOYED_CANARY_PASS_PAUSED`

前端使用 `RouteFiBscUnifiedBundleExecutorV3.json` 解码。该 ABI 已合并 Executor、Validator、执行模块和精确输出重报价过程中会向外冒泡的自定义错误。

| 错误 | 含义 | 前端处理 |
|---|---|---|
| `AllPlansFailed(lastFailureSelector,lastFailureHash)` | bundle 中最多三个固定方案均执行失败；两个字段用于后端关联具体下游失败，不代表没有流动性 | 不重发原 calldata；上报 request、bundleHash、calldata、错误数据和 RPC endpoint 后重新报价 |
| `InputLimitExceeded()` | 成交前重新倒推的实际输入超过用户上限或该方案上限 | 重新报价；只有用户明确同意后才能提高滑点/最大输入 |
| `PlanRequoteFailed()` | bundle 固定 Pool 在提交时已经无法重新报价，或当前安全/配置状态不再允许 | 清除整份 bundle 并重新报价；不要只换 amountIn/maxAmountIn |
| `InvalidBundle()` | request、payer、recipient、金额、planHash、bundleHash、msg.value、attemptGasLimit 或上限关系不一致 | 前端编码错误或旧数据混用；重新构造，禁止重发 |
| `BundleNotLive()` | 区块窗口未开始、已过期、跨度过大或 deadline 已过 | 立即重新报价 |
| `StaleRoutingConfiguration()` | 中间币/父级图版本已变化 | 清除 route 和 bundle，重新报价 |
| `StaleVenueConfiguration()` | Venue、费率、收费地址或报价依赖已变化 | 清除 route 和 bundle，重新报价 |
| `InsufficientOutput()` | 最终收币地址余额增量低于 exact-input 的 userMinOut 或 exact-output 的 amountOut | 不降低保护后盲重试；重新报价并检查税率/价格变化 |
| `InsufficientSettledFee()` | 手续费兑换后的真实到账低于 bundle 保护值 | 重新报价；可能是手续费池价格变化或税率变化 |
| `FeeNotCharged()` | 路线要求收费但没有在固定锚点形成有效手续费 | 合约/配置异常，停止提交并上报 |
| `UnexpectedMsgValue()` | ERC-20 输入却携带了 BNB value | ERC-20 交易把 value 改为 0 后重新编码和估算 Gas |
| `NativeRefundFailed()` | exact-output 成功后，付款钱包拒绝接收剩余 BNB | 使用能接收 BNB 的 EOA/钱包合约；不要原样重复 |
| `NativeTransferFailed()` | 原生 BNB 输出转给 recipient 失败 | 检查 recipient 是否能接收 BNB |
| `DependencyHasNoCode()` | 部署时模块地址没有 runtime code | 部署 Gate 错误，前端不可使用该地址 |
| `DirectCallForbidden()` | 用户或外部合约直接调用了只能 delegatecall 的执行模块 | 前端只能调用统一 Executor |
| `OnlySelf()` | 外部直接调用了 Executor 的内部单方案入口 | 前端只能调用两个公开 swap 方法 |

还可能看到字符串 revert：

| 字符串 | 含义 |
|---|---|
| `PAUSED` | 新 Executor 尚未开放或被紧急暂停 |
| `REENTRANCY` | 同一交易发生重入调用 |
| `TAX_TOO_HIGH` | 实际转账税超过 TokenSafetyRegistry 当前允许值 |
| `SAFE_ERC20_TRANSFER` / `SAFE_ERC20_TRANSFER_FROM` / `SAFE_ERC20_APPROVE_RESET` / `SAFE_ERC20_APPROVE` / `SAFE_ERC20_NO_CODE` | ERC-20 transfer/transferFrom/approve 不兼容、主动拒绝或地址没有代码 |
| Adapter 的 `EXPIRED`、`BAD_*`、`POOL_*` | 固定 Pool、PoolKey、hookData、授权或 deadline 在下游验证失败 |

报价函数不一定 revert。正常的“无结果”返回 `(ok=false, bundle, reason)`：

| reason | 含义 | 展示 |
|---|---|---|
| `BAD_REQUEST` | 地址、金额、payer/recipient 或滑点参数不合法 | 参数错误 |
| `TOKEN_BLOCKED` | 输入或输出币已被安全策略阻止 | 代币暂不支持 |
| `NO_EXECUTABLE_ROUTE` | 在当前受控候选和固定 Gas 预算内没有可执行路线 | 当前暂无可用路径 |
| `SEARCH_BUDGET_EXHAUSTED` | 候选太多或昂贵协议探测预算达到上限 | 路由繁忙/节点限制；不能显示“无流动性” |
| `BAD_CHILD_HINT` | 子母币配置不对应本次端点或字段非法 | 刷新 token-list 配置 |
| `CHILD_HINT_BUDGET` | hint、母币或组合数量超过固定上限 | 修正代币配置 |
| `CHILD_ROUTER_UNAPPROVED` | 子母币 Router/Factory/WBNB 不是部署批准值 | 配置不可用 |
| `CHILD_PAIR_MISSING` | Factory.getPair 没有返回真实 Pair | 配置对应池不存在 |
| `NO_CHILD_ROUTE` | hints 合法，但当前固定池无法完成整条路线 | 当前暂无可用子母币路径 |

RPC timeout、HTTP 429、missing trie、节点 Gas cap 和空响应不是合约错误，也不能转换成 `NO_EXECUTABLE_ROUTE`。这类情况显示“节点暂不可用”，轮换公共 endpoint 后重新调用。
