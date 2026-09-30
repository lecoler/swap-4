# 共用交易约束

仅记录跨体系原则；协议差异见 [体系入口](README.md)，代码位置见 [架构索引](../architecture/frontend-map.md)。
下面明确标注 EVM 的规则不适用于 Solana。

## 跨体系

- 金额使用既有十进制字符串和整数工具，不经 Number 丢失链上精度；输入遵守代币 decimals 和既有编辑限制。
- 换向使用点击时金额快照；报价写回不改变主动编辑侧。迟到结果不能覆盖新的链、账户、币对或金额。
- 显示 estimate、缓存价格和真实可执行报价分开。显示缓存不生成授权需求、执行保护或交易载荷。
- 报价和缓存按生态、链、账户、币对、方向及实际来源/版本隔离，不跨上下文复用。
- 确定性失败或过期必须撤销对应执行状态，不能伪造报价或静默放宽用户保护。
- SDK、钱包、报价/交易模型归各自生态；shared 只接受 view model 和动作。
- 常用币、选币规则和币对限制使用现有唯一配置；恢复历史币对须等待缓存列表，不以临时默认币对覆盖。
- 钱包拒签视为用户取消，不自动重试请求；已广播交易继续现有确认/历史流程，关闭 Toast 不终止跟踪。
- 榜单购买只切换币对并清空金额，不自动提交；回调读取最新上下文。成功成交后再补充可选历史价格，不以当前行情改写旧价格。
- 动态保护与手动偏好分开；临时测量失败不永久改写用户偏好。缺失/无效证据不能伪造为零或“安全”。
- 余额查询失败保持未知或同账户、同链、同币的最近值，不用失败/缺失结果补 0；部分成功分别保留。未完成的余额读取在网络恢复后沿既有冷却和刷新调度重试，不能永久占用已完成标记。
- 真实签名、转账、部署及资金操作遵守用户授权；程序可正常使用环境变量，AI 不查看或输出其中的值，见 [AGENTS.md](../../AGENTS.md)。

## EVM 共用执行层

模式扩展、公共 UI、总税率与自动滑点的具体契约见 [EVM 模式契约](evm-trade-mode-contract.md)。

- 沿当前报价源注册选择能力，不在前端新增多源最佳报价竞价；显式非 BSC V2 子币按既有注册执行。
- 钱包错链不能提交。target 与 ERC-20 spender 分别建模，从当前引擎/Profile/intent 解析；历史 spender 只供授权管理。
- allowance snapshot 按 chain/account/token/spender/revision/mode/required 隔离；未知或过期不能冒充已授权，精准/无限模式沿用共享策略。
- 点击建立 SubmitAttempt，等待依赖/授权时保持报价刷新，实际构造/发送阶段才按既有策略暂停。CTA 保持单一语义，原因放 ErrorBanner。
- Swap 报价、价格、账户动态税、路径重新寻优、授权和测税重试的刷新时间统一查 `src/ecosystems/evm/config/quote-lifetime.ts`；报价软/硬有效期也由此派生。各任务保留各自频率，到期后台更新，不因刷新主动清空可用税率或禁用交易按钮；长期持久缓存清理仍归各领域 retention 策略。
- 默认 Gas 价独立按 15 秒调度并复用钱包缓存；报价/市价 tick 不强制重读 Gas，设置中的显式刷新仍可主动更新。
- 同账户、币对、方向、模式和 spender 最近已可交易时，金额变化保留可点击的交易意图，后台静默重建当前金额的报价及授权决策；按钮可点击不代表旧额度或旧交易参数可直接使用。无缓存的首次检查、余额不足、明确失败和实际提交仍按原规则处理。
- 执行前验证当前 executable quote 与最终 payload 身份，不暗中替换路线、plan、calldata 或扩大滑点。
- EVM 单笔授权、Swap、Native Wrap 与 Liquidity 的最终 Gas 预检走项目内置 RPC，按当前健康排序固定选择一个可用 endpoint；消费最终 payload，复用已准备的 GasLimit，否则零重试估算并加 20% 缓冲。失败不换节点/重新报价以强行重试交易预检。签名、发送及钱包管理的原子批量调用仍交给已连接钱包。
- 独立授权 receipt 后强制复查 allowance；单笔授权不自动发 Swap，上下文变化废弃旧提交计划。
- 同链同交易哈希共享回执监听，正常走公共 RPC，失败或持续未收录时才查询钱包；钱包兜底核对当前链。确认超时保留未知，不伪装失败。Swap 有 hash 时仅在回执后执行一轮余额聚合刷新，同时写页面与选币缓存；切链/切账户后的旧结果不写当前页面。
- 共用实现见 [wallet](../../src/ecosystems/evm/domains/wallet/)、[Swap page](../../src/ecosystems/evm/features/swap/page/)、[Swap tx](../../src/ecosystems/evm/features/swap/tx/)。
- Native Wrap 使用 [native-wrap](../../src/ecosystems/evm/domains/quotes/native-wrap/) 的独立 quote/final 入口，不强行套聚合路线。
- GoPlus 负向字段只在正向标签中反转显示，不改风险判定；第三方税率仅消费成功、方向有效的数据，0 税是有效值。钱包添加代币不持久化无法可靠判断的“已添加”状态。

## 各自维护的规则

Unified plan/Simulator、RouteFi Route/Handler 和 Solana 预模拟/高度窗口只在各自目录维护。
PGP 交易类型和其他链参数查 Profile 与 [接链规范](../development/evm-chain-integration.md)。
Liquidity 授权及仓位生命周期见 [流动性](../liquidity/README.md)。
UI、存储、语言、发布和性能约束见 [开发维护](../development/README.md)，不混写成某个交易协议的规则。
