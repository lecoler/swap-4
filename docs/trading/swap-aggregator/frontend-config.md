# 新聚合 Swap：前端参数准备

本页记录当前配置及扩展资料。接口见 [架构](README.md)，ABI 从编译产物生成。本轮仅 Robinhood 的 Uniswap V2/V3/V4；新模式统一在前端准备池身份、调用已部署候选合约批量读深度，合约不保存来源配置。

## 独立配置与接入边界

配置、ABI 和部署映射位于 `src/ecosystems/evm/domains/swap-aggregator/`。新版七合约已部署并回读通过，前端映射与 ABI 已从同一部署清单生成；版本校验禁止新旧报价接口混用。未迁移链保持原配置，生产前端未发布：

```text
src/ecosystems/evm/domains/swap-aggregator/
  chain-support.ts  # 仅包含链 ID 与启用开关，避免地址/模板进入首屏
  config/robinhood/
    profile.ts       # 启用状态、EI/EO 能力、中间币、跳数等请求默认值
    sources.ts       # Factory/initCodeHash、V3 fee、V4 Manager/StateView/模板
    v4-template-policy.ts # 通用模板和按币对选取特殊模板
    v4-scoped-templates.json # 模板表与适用币对索引，不缓存深度
    hooks.ts         # 前端显式 Hook 数据优先，未配置默认 0x；报价与执行一致
    required-pools.ts # 代币协议要求的固定首末池，复用候选约束接口
  abi/               # 从新合约编译产物生成的 ABI
  deployments/       # 从新合约部署清单生成的逐链地址与适配器映射
  candidate-request.ts # 整笔端点及固定首末腿的请求构造
  pool-address.ts    # V2/V3 CREATE2 地址、V4 PoolId 本地计算
  candidate-discovery.ts # 有界分批读取、去重、双端逐层发现及关联筛选
  route-enumeration.ts # 完整路线枚举、固定首末腿/中间最大池/跳数约束
  client.ts          # latest 候选、寻路、固定重报价和真实 EI/EO 模拟
```

- chainId、RPC、包装币及现有基础币信息复用项目唯一配置，不复制第二份基础币表。费用配置仅由报价/执行合约读取新主入口，前端不发起收费配置请求；适配器对应的协议依赖以实际构造参数核对。
- Robinhood 热门代币统一维护在 `config/profiles/robinhood/tokens.ts` 的 `ROBINHOOD_HOT_TOKENS`，44 个继续展示且不自动作为中间币；后端若返回其中某币作为端点的配对币，可按下方目录规则加入。显式基础中间币 ETH/USDG，包装币自动加入，最大四跳。
- 前端候选编排根据 `wrappedNative` 自动加入 ETH/WETH 两个节点；中间币配置中的 ETH 不会排除 WETH。仅当路线相邻协议使用的实际币种不同，或输入/输出需要转换时，执行计划才加入包装/解包；V4 原生 ETH PoolKey 不替换成 WETH。
- 当前升级清单为 `ca/swap/robinhood/deployments/robinhood-mainnet-v7.json`，包含公开地址、构造参数、代码/ABI 版本及交易哈希；仅替换 CandidatePools，其余六合约沿用 v6。前端 `deployments/` 为生成产物，不维护两份可独立修改的地址表。产物不包含凭据。
- 通过现有报价源注册器和独立 `features/swap/modes/swap-aggregator/` 接入。Robinhood 普通交易使用 `swap-aggregator` 页面模式；选币、刷新和授权预读均归新引擎，不进入 RouteFi 直接报价、旧缓存展示或旧 Handler 测税分支。新报价失败不自动换旧引擎。Native Wrap 沿原专用模式，其他 EVM 链仍选择原模式。
- 前端不再提供后台批量寻优开关或跨轮次续跑状态。金额变化先固定重报，再静默执行一轮正常路径报价；周期和失败保留规则见 [缓存路径与固定重报价](README.md#缓存路径与固定重报价)。筛选位于新交易模式模块，注册时注入领域报价源；公共页面和其他引擎不承担筛选，领域层不反向依赖 features。单次路径报价继续有界批量调用合约，见 [筛选与完整路线计量](README.md#筛选与完整路线计量)。
- 候选价格快照由已核验公开部署清单的 `poolSnapshots` 标记启用，不通过失败 RPC 探测能力。新模式注入金额路线筛选器，V2 fee 配置须与对应适配器一致；同一次候选批量调用携带预估所需价格/储备，无旧市价辅助合约依赖。未标记的地址继续原读取方式；能力、剪枝和金额缓存边界见架构文档。
- 新模式维护后端目录请求和必要候选/报价调用，不额外查链 ID、区块或收费配置。链上请求使用 latest，不绑定同块；目录的跨页水位一致性只用于完整读取目录。失效请求停止派发，失败不当作无池。批量边界见 [候选池合约](README.md#候选池合约)，成功数量先发布，缓存异步落盘。
- 概览隐藏独立 ETH/WETH 转换，中间节点显示 WETH；高级详情显示逐跳池地址/PoolId、协议 fee、Hook 和 tickSpacing，不展示平台手续费金额；实际收费、报价及执行数据不改写。
- 路线结构持久缓存后按当前金额重报价，当前会话继续复用公共展示汇率缓存；不读取旧引擎的种子汇率。公共 `QuoteResult` 金额使用最小单位字符串；EO 以最大支付为展示基础，额外输入成本用于自动保护，沿用既有滑点和金额限制行。显示策略与公共 UI 边界统一遵循 [模式契约](../evm-trade-mode-contract.md#公共展示与状态)。
- 配置独立不等于共用代码自动无影响：动态税类型、证据、保护和缓存的升级保留旧兼容分支，回归 BSC Unified 与未迁移 RouteFi；不改旧链的 target/spender、ABI 或默认协议参数。
- 内盘部署独立映射在 `deployments/robinhood-markets.ts`，两曲线适配器合入当前部署能力；来源/锚点在 `config/robinhood/markets.ts`。后续链新增同级配置，不改其他链引擎。

## 内盘选币能力

按 [选币与模式切换](launchpads.md#选币与模式切换)接入。已核验市场部署存在时，Robinhood 开启 poolDetection 并加载新模式 selection，failurePolicy=block；选币完成即批量分类，结果驱动 `swap-aggregator` / `swap-aggregator-internal`、executionReady 与 recipientPolicy。报价源、缓存、EI/EO、接收能力消费同一上下文，公共 UI 不解析平台。tokenPrices loader 独立注册，缺市场部署时不启用新辅助能力。

三辅助入口共用分类结果/来源配置：MarketLens 读取详情，TokenPriceLens 统一价格；金额变化不重复分类，不新增金额前置请求。其他链保持各自 selection 与初始化流程。

## 后端目录与统一候选发现

后端编排位于 `features/swap/modes/swap-aggregator/`：`pool-directory.ts` 解析/缓存目录，`directory-depths.ts` 批量预读 V4 状态，`directory-discovery.ts` 编排筛选与扩展，`quote-source.ts` 经原注册器注入领域报价源，`config/<链名>.ts` 保存链级接入参数。批量读取与组合复用领域层 `candidate-discovery.ts`；新增链复用同一流程，再补来源/适配器及模板策略。

- Robinhood 临时接口：`POST https://curliness-unsnap-smoked.ngrok-free.dev/v1/chains/4663/v4/pools?pageSize=1000`，JSON 仅为 `{tokens: address[]}`，每次 1–32 个去重后的真实地址，原生币用零地址；每页最多 1000 条，继续分页直至取全，不是只取前 1000 池。请求头含 `ngrok-skip-browser-warning: true`，匿名请求使用 `credentials: omit`。端点只在链级配置维护，不传钱包身份、余额、授权或签名。
- 仅接受 schema 4、对应 chainId、`READY/COMPLETE` 的原始目录。返回单一 `pools`，每个池至少包含一个请求币；按 Manager+PoolId 去重。分页保持同一 tokens 数组及顺序，逐页校验返回 tokens、水位、revision、PoolKey/PoolId 和初始化块；大整数先保留原始精度，直到 `nextCursor=null` 才完成。快照变化/失效游标最多整体重启一次；429 遵守冷却，WARMING、数据库不可用、超时/HTML/网络错误不当空目录或回退旧引擎。COMPLETE 仅代表目录水位内覆盖，不代表链头、流动性或可交易性。
- 完整代币目录仅内存缓存 30 秒，不缓存深度/数量、不持久化后台地址数据。只缓存本次查询的 tokens，响应中的另一侧币不因此视为已查全；后续请求只补查缺失目录。同一目录实例按币共享未完成请求，金额变化、换向和重叠批次不重复请求已有查询中的币。取消只停止该报价等待；已发出的页允许完成，完整目录可缓存供新报价复用，无有效等待者时不继续分页或重试，不缓存半页结果。缓存路线的固定重报跳过目录；端点/链/部署/发现策略、模板版本、Hook 数据配置及当前常用币名单隔离。每页超时 20 秒，合法空目录可继续用基础配置探测。
- **后端查询只排除常用币**：名单复用现有 Profile，含 ETH/WETH。先过滤再生成 tokens；单边非常用币只传该币，不使用假地址；过滤后为空则不请求。热门币与其他非常用币同样查询，后续补查沿用同一规则。
- **两端均为常用币**：不请求后端；保留真实端点、基础中间币和固定腿，使用通用模板及该币对的特殊模板；热门名单不自动整表加入中间币。
- **至少一端为非常用币（含热门币）**：先按配置 Manager 读取目录真实 V4 池，每批最多 1000 池、最多两批并发，沿用快照接口的 Gas 预算。不存在/未初始化池和所有 `L=0` 池均过滤，自定义 Hook 不例外；仅明确固定首末腿免于零深度过滤。读取失败保留诊断，不伪装成零深度。原端点、配置常用币、显式中间币和固定腿衔接币始终保留，V2/V3 不因某个 V4 池为空而跳过这些基础币。
- **共用筛选结果**：可用 V4 配对币与基础币去重，三协议共用集合；后端完整 PoolKey 只用于其真实币对，叠加通用及适用币对模板。预读结果（包括空池和失败状态）只在本次寻路内复用，后续模板探测及扩展不重复读取；不跨独立报价缓存链上状态。
- **覆盖边界**：V4 目录不提供 V2/V3 池或它们独有的配对币；仅在 V2/V3 存在的中转币若不在基础/显式集合中，当前发现及无报价扩展都不会自动补齐。检查漏池时先核对协议、Factory 和中转币，再检查深度/路线筛选；其他 Factory 的 V3 池不能直接复用已绑定 Uniswap Factory 的适配器。
- **统一批量读深度**：V2/V3 在前端计算地址，V4 在前端计算 PoolId，当前部署调用 `readV2Snapshots/readV3Snapshots/readV4Snapshots` 同时读取深度/价格。未启用快照的地址保留 Depths 接口兼容。无五币阈值或前端 `findCandidates` 分支；满足币数、池数及 Gas 组包边界时一次 Multicall3，超出时双端逐层、有界分批，使用相同来源、固定腿、深度过滤和四跳关联规则。
- **首轮范围**：只查非常用端点目录，包含热门端点。预筛后的总币数超过紧凑读取边界（当前 6 币）时，先用原端点、常用币、显式中间币和固定腿衔接币报价直连及基础中转；否则使用全部保留币。四跳上限不变，不提前补查关联币；成功即返回，不承诺扩展集合中的最优价格。有效缓存路线仍固定重报。
- **无报价时只扩展一轮**：首轮完成并返回 `NO_ROUTE/ALL_QUOTES_FAILED`，且有延后币或非常用关联币时，才通过 `expandCandidates` 启用完整保留币集合、按前沿补连接并重报。复用本次池状态和端点目录缓存；目录每批最多 32 币、最多两批并发，不查常用币或递归加入集合外币。RPC/目录异常、OOG 导致未完成、取消或迟到请求不触发扩展；两轮均失败交原错误流程，不开启后台寻优。发现策略版本隔离旧路线缓存。
- 后端不能指定执行器、授权对象、适配器或 StateView；这些来自本链配置。未知 Manager 的记录保留诊断并跳过。自定义 Hook 不按名单排除：有前端显式数据时使用该数据，否则默认 `hookData=0x`；由实际调用确定该路线能否成交。报价、动态税和执行使用同一 Hook 数据，普通与固定池都遵守此规则。
- 路线缓存只保存成功报价的计划，不保存“暂无流动性”错误；无可用缓存时下次请求重新发现和报价。Hook 处理规则调整时更新发现策略版本，隔离按旧规则选出的成功路线；目录原始池记录缓存无需因此清除。
- 目录分页、前沿数量及路线批次数会增加总延迟；候选与路线均按既有工作量边界组包，不强求任意范围都只有两次 RPC。不把“目录 COMPLETE”或“已评估完成”表述为所有链上路线全局最优。

## 提前准备的资料

| 类别 | 内容 | 用途与边界 |
| --- | --- | --- |
| 链与基础币 | chainId、现有 RPC/Profile、wrappedNative、代币地址与 decimals | ETH 用零地址，WETH 保留真实地址；沿已有链配置，不另建重复币表 |
| 平台来源 | 稳定来源标识、协议类型/版本、部署地址、官方 ABI/源码或文档 | 一个 Swap 可对应多个协议来源；显示名称不能代替 Factory/PoolManager 身份 |
| V2 来源 | 每个 Factory、对应池 initCodeHash | 本地 CREATE2 计算 Pair；未知 hash 明确拒绝，不套用其他 Factory 的值；Router/池费归适配器资料 |
| V3 来源 | 每个 Factory、池 initCodeHash 及 `feeTiers[]` | 本地按 fee 计算地址；本链 hash 已与 Factory getter 抽样核对，不假定所有分叉相同 |
| V4 来源 | 每个 PoolManager、配套 StateView、`templates[]`、存储布局 | 每条模板绑定 `(fee,tickSpacing,hooks)`；完整 PoolKey 本地算 PoolId，按 Manager 分批。当前批量接口要求标准 Uniswap V4 布局 |
| 路径范围 | `intermediates[]`、`maxHops`；模式内输出前三候选和 `largestPoolIds`；费用锚点由合约决定 | 按已有 ETH/USDG 中转要求准备；NVDA 等测试币可按需要加入。收费资格从主入口读取，不因加入中间币而成为收费币 |
| Hook 数据规则 | `hooks.ts` 的 `ROBINHOOD_HOOK_DATA` 用小写 Hook 地址配置显式 bytes；未配置默认 `0x` | 显式数据不被默认值覆盖；不以 Hook 名单阻止候选入场，报价、动态税和执行保持一致 |
| 固定交易入口（按需） | 整笔 `request.tokenIn/tokenOut`；固定腿独立的 `tokenIn/tokenOut` 与首/末位置；V2/V3 池地址或 V4 PoolManager 与完整 PoolKey | 整笔 `USDT→A`、固定末腿 `B→A` 同时传入；B 自动参与连接，不覆盖 USDT。普通模板探测不要求全量池名单，PoolId 单独不能恢复 PoolKey |

平台执行依赖如 V2 Router、V3 SwapRouter/Quoter、V4 Universal Router/Permit2 一并作为开发资料收集；适配器按实际部署绑定和验证，候选请求不重复携带无关的执行地址。

内盘协议/版本、市场或管理合约、募集币读取与买卖数据见 [发行平台契约](launchpads.md)。前端识别后生成首/末内盘描述，不要求独立池地址，不把迁移状态写成永久配置。

## V4 模板与 hookData

按 PoolManager 分组保存模板，每条保留准确组合。例如以下条目来自项目现有种子文件：

```json
{
  "fee": 8388608,
  "tickSpacing": 60,
  "hooks": "0x594e8e6281edf2d363a0293a50004cf868e7a080"
}
```

- 普通 fee 使用协议原始整数，例如 `3000` 表示 `0.3%`；V4 动态 fee 的 PoolKey 值为 `0x800000`（十进制 `8388608`），不是当前交易费率，也不能替换成当前费率。
- PoolKey 还包含排序后的 `currency0/currency1`；普通探测由输入币、中间币和模板组合得到，固定 V4 池则直接提供完整 PoolKey。无 Hook 用零地址。定义依据：[PoolKey](https://github.com/Uniswap/v4-core/blob/main/src/types/PoolKey.sol)、[LPFeeLibrary](https://github.com/Uniswap/v4-core/blob/main/src/libraries/LPFeeLibrary.sol)。
- 当前 `hooks.ts` 对内置及目录返回的 Hook 读取前端显式配置，缺省返回 `0x`。尚未提供所需非空数据的池可能实际报价失败，按现有分支错误处理；不提前按 Hook 地址排除，也不把一次失败作为永久禁用依据。
- 附带可复查的示例 PoolKey、代币和买卖 EI/EO 样例，便于抽样验证与定位错误；无需维护 Hook 核验名单或补全所有 Hook 后才部署。
- 模板覆盖不足会漏掉池；数量再多也不代表覆盖全部 V4。按实际平台维护模板即可，无需注册全量池。某次报价失败不等于永久删除模板。
- 通用模板为无 Hook `(100,1)/(500,10)/(3000,60)/(10000,200)`，是项目默认值而非官方完整枚举。特殊模板由 `v4-scoped-templates.json` 绑定 Manager、币对和准确元组，不拿某个币的 Hook/费率组合探测全部币对；适用币对内保留当前零深度的已初始化池模板，深度仍实时读取。
- `v4-templates.json` 保留宽范围维护/验证种子，不再作为产品全局探测表。增加热门币或发现新特殊池时更新币对配置及内容版本；生成工具见 [模板覆盖验证](validation.md#工具入口)。当前配置覆盖维护快照中种子命中的池，不保证发现今后所有新特殊池。
- 主交易筛选已移至新交易模式模块；主路线无收费币时免收，不提供费用支路参数。`depthFiltered/liquidityFiltered/prunedByK/evaluationComplete` 诊断必须随新分工保留，不声称全量最优。
- ATC 的 USDG 池模板为 `fee=400000、tickSpacing=4000、hooks=0`；fee 为 40%，不能按“高费率无效”删除。
- STANDARD（`0x88ad8ddf1e3898412146a534538d418c6f8a9062`）在开启的 venue gate 下只允许专用 TaxHook 授权的 PoolManager 转账。`required-pools.ts` 将买入末池/卖出首池绑定为 ETH/STANDARD，`fee=10000、tickSpacing=200、hooks=0xf1ee073811b14359d850825e48d200483200edcd`，`hookData=0x`；原始输入/输出币及其余路线继续正常寻路。约束纳入路线缓存身份，避免复用旧无 Hook 计划。该配置依据其已验证源码和 Initialize 事件维护，不是所有币的默认固定池政策；协议规则变化后重新验证配置。

## 项目已有资料

以下是协议配置和历史种子入口；新合约地址以部署清单为准，种子不代表所有金额或身份均能成交。

| 资料 | 入口 |
| --- | --- |
| Robinhood chainId、V2 Factory/Router、V3 Factory/Router | [链地址](../../../src/ecosystems/evm/config/profiles/robinhood/addresses.ts)；其中旧 RouteFi Executor/QuoteEngine 不能用作新聚合合约地址 |
| WETH、USDG 地址 | [共用链地址](../../../src/ecosystems/evm/config/chain-addresses.ts) |
| V4 PoolManager、StateView、Quoter、Universal Router | [V4 验证工具常量](../../../scripts/lib/robinhood-v4-validation.mjs)；Quoter 是验证对照来源，不代替新报价链路 |
| V4 模板及非零 Hook 种子 | [模板文件](../../../scripts/fixtures/robinhood-v4-templates.json)；保留原组合，逐次重新探测，历史种子不保证当前成交或任意 hookData 兼容 |
| 已提供样本与回归要求 | [验证约定](validation.md) |

本轮从这些资料补充 Uniswap 来源覆盖、特殊 hookData 规范及样例，不必重新收集已有地址；实际启用前重新核验部署与接口。

## 开发部署后提供的配置

- 新主入口、候选池、路径、数量预估和各适配器地址，以及来源到适配器的映射；由实际部署产物生成。
- ABI、错误表、协议数据编码、部署/配置 revision，以及动态税 EI/EO 能力和缓存证据版本；逐链一起切换。
- 费用地址、费率、收费币列表及费用结算币以主入口 `getFeeConfig()` 为事实源；前端不发起该查询，也不维护可与链上分叉的收费表。
- 未迁移 EVM 链保持原部署与旧动态税兼容配置；全 EVM 切换验收后按计划清理兼容分支。

用户无需准备每笔最终路线、段预算、实际付款凭证或实际退款；路线和预计资金由报价产生，执行实测由主入口与适配器产生。无须为路径排名准备美元市价或 TVL。
