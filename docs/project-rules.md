# 产品与交易关键约束

核对日期：2026-09-06。业务修改时按需读；AI 执行规则见 [AGENTS.md](../AGENTS.md)。
这里只保留跨模块和高风险约束，具体字段、样例和 UI 像素参数查代码及专项规范。

## 架构

- BSC Swap 只走 Unified；其他 EVM 用各链 RouteFi；Solana 独立。Native Wrap、显式非 BSC V2 子币保持原注册规则。
- 链差异进入 Profile/capability/adapter，不复制页面或状态机。shared 不导入生态实现，domain 不反向依赖页面。
- 保持 `W` / `w` 命名及存储兼容。Liquidity 只支持当前配置的 V2/V3，不能从 Swap 的 V4 能力推导 V4 Liquidity。
- 不在前端做多源最佳报价竞价，不把 Handler/PriceLens 展示价格作为结算或安全依据。

## 报价与金额

- 金额计算使用已有十进制字符串和 BigInt 工具；手动输入保持 decimals 与小数 9 位有效数字限制。只读链上数量不能经 Number 丢精度。
- 换向使用点击时金额快照，按结果代币精度处理；被动报价写回不能改变主动编辑侧。迟到请求不能覆盖新输入、账户、链或币对。
- 展示 estimate/QuoteRate/USD 与 executable quote 分离；展示缓存不生成执行 key、授权需求、保护金额或 calldata。
- Route 与执行身份按链、方向、币对、quote side、账户及相关 Profile/revision 隔离；不反推反向路线或跨币对复用。
- 软刷新与硬失效分别处理。确定性失败或超过硬有效期必须撤销执行状态；不能靠旧报价兜底。
- 报价、价格和 readiness 各自调度；等待依赖/授权时继续报价，真正构造/发送时才按 SubmitAttempt 暂停。

## 授权与交易

- 钱包错链时不能进入提交。target 与 spender 分别建模，只用当前 Profile/路线解析值；历史 spender 只供撤销授权。
- allowance snapshot 按完整上下文及 revision 隔离，未知/过期状态不能冒充已授权；精准/无限授权沿用现有策略。
- 只按同上下文 executable Route/plan 提交；不悄悄替换 calldata、路线或扩大滑点。
- 最终 Gas 预估使用最终 payload，复用已经准备的 GasLimit；未准备时由当前预检入口零重试估算并应用共享缓冲。失败展示错误，不恢复旧文档中的换节点/重新报价重试。见 [transaction-preflight.ts](../src/ecosystems/evm/domains/wallet/transaction-preflight.ts) 及实际 submit runtime。
- 钱包拒签是取消，不是 RPC 重试信号。独立授权 receipt 成功后强制复查 allowance，不能自动发送 Swap；上下文变化废弃旧计划。
- CTA 只有一个语义动作，诊断原因放入 ErrorBanner；旧 SwapStatus 不重新接管按钮。
- PGP 保持 legacy Type-0。Liquidity 授权后用新余额、金额、滑点、deadline 重建 payload；最终 receipt 成功才切回管理页。
- 真实交易、签名、部署、充值按用户明确授权执行；程序可正常使用环境变量，AI 不查看或输出其中的值。

## 税率、风险与业务展示

- 自动滑点偏好与测税运行态分离；临时失败不永久关闭用户偏好。税率 evidence 按账户/方向/路线隔离，缺失不伪造为 0，整体失败不抹除已完成的方向证据。
- BSC Unified 和 RouteFi 的测税/执行语义分别见 [Unified](bsc-unified-integration.md)、[RouteFi](routefi-onchain-integration.md)，不混用状态机。
- 内盘募集币、阶段、税率来自协议能力，不按单币硬编码。四类内盘产品层只允许 Exact Input。
- GoPlus 负向字段在正向标签中只反转显示，不改风险判定；第三方税率仅消费成功、方向有效的数据，0 税是有效值。
- 常用币、选币规则和币对限制使用唯一配置；恢复历史币对须等待缓存列表，不以临时默认币对覆盖。
- 榜单购买仅切币并清空金额，不自动交易；缓存卡片必须调用最新上下文回调。钱包添加代币不持久化无法可靠判断的“已添加”状态。
- 成交价格只在成功记录后异步补充，缺价不阻断历史；不按当前行情重写历史价格。关闭 Toast 不终止已广播交易跟踪。
- Solana 保持独立预模拟、blockheight 签名窗口、preflight 与 confirmed 确认流程，不恢复盲重发。

## 存储、兼容与交付

- 静态 JSON 按 [后端契约](backend/README.md) 发布；Manifest 单飞，大对象进 IndexedDB，清理旧兼容前核对生产数据、缓存迁移和回滚依赖，不按文档年龄删除代码。
- shared BaseDialog 管理 visualViewport、固定目标高度、滚动锁和焦点；旧设备 UI 与故障经验见 [兼容规范](legacy-device-compatibility.md)。
- ES2020/BigInt 业务基线、ES5 启动脚本、旧布局和可选 API 降级保持；不为重构引入未核验的新最低设备要求。
- 根据风险验证，不弱化断言或预算；性能对照遵循 [性能预算](performance-budget.md)。纯文档变更无需新增业务测试。
- 部署根路径保持 `/`，服务器提供路由回退，版本来自 `public/version.json`。
- `package:zip` 包含版本递增和外部分发，不当作普通本地压缩命令。合并 master、发布按用户授权执行。
