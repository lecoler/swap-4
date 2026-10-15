# 运行时与加载边界

核对日期：2026-09-06。模块位置见 [复用索引](frontend-map.md)，体积门禁见 [性能预算](../development/performance.md)。

## 依赖方向

`App → 当前生态 Shell → 当前链 Profile / 当前路由 → 按需业务 runtime`

- App 只保留轻量网络描述、启动和生态选择，不静态加载 EVM RPC/viem/Handler 或 Solana SDK。
- shared 接收链无关模型，不能 import EVM/Solana。生态 adapter 负责转换，不能共享两个生态的钱包/quote 状态。
- EVM domain 可以依赖 shared；不能反向依赖 feature/page。金额估算、缓存数据库和日志归各自领域。
- 链差异通过动态 Profile、registry、capability 和 adapter 注入。新增链不复制 EvmShell/SwapPage。
- 类型引用使用 type import；barrel 不是默认入口，修改导出后检查传递依赖。

## 启动与加载时机

- EVM Shell、当前路由 bootstrap 和目标链 RPC quick selection 并行；切链不能借用上一链 active endpoint。
- 首次展示所需语言和页面完成后退出启动 Loading；使用已加载页面，避免再次出现业务页面 Loading。
- TokenSelector 的 pointerdown/focus/hover/click 意图复用 lazy loader。只预载当前链所需引擎；BSC 不预载旧 RouteFi 寻路。
- EVM 输入意图按当前注册来源加载新聚合引擎和刷新协调器；不再预加载旧 Unified/RouteFi 交易模式，内盘详情由当前模式按需提供。
- 报价协调器不静态带入 RouteFi、旧内盘、readiness 或价格全部路径。提交依赖按既有阶段预取，避免与首次报价争带宽。
- Banner、榜单、公告 controller、风险、K 线、Footer 等保持分级延迟/可见性加载；不为“预取”把 Manifest 和所有内容提前拉回首屏。
- Solana 的轻量地址/选择/金额视图不依赖 SDK。需要 SDK 时必须通过 sdk-runtime 安装 Buffer 后求值。

## 构建压缩边界

- 语言源码继续使用完整英文键；[构建插件](../../scripts/build/compact-locales.ts) 仅在 build 时压缩长键，[查找函数](../../src/shared/i18n/message-key.ts) 与其共用确定性规则。所有语言与分组仍按原时机加载，英文及缺失翻译仍回退到调用方原文，不持久化压缩键。
- 语言字典保持单个 `LocaleMessages` 字面量；构建遇到不支持的表达式或键冲突会失败，不静默发布错误翻译。
- `vite.config.ts` 仅显式整合同时需要的 UI 基础模块、交易金额视图和 BSC 内盘地址访问器；Preact compat、SDK、官方详情 ABI 与客户端保持独立加载边界。
- 浏览器 ABI 保留方法、参数名称、类型、顺序、tuple 结构及状态属性，省去编译器 `internalType` 元数据；参考契约 ABI 保留原貌。

## 状态和缓存

- 周期 quote task 按身份稳定注册；最新结果、allowance 和动态滑点对象变化不重新注册同一任务。
- readiness 与价格独立；SubmitAttempt 只在真实构造/发送阶段暂停报价，不能用旧 loading 布尔值冻结调度。
- 异步返回在写入前复核链、账户、币对、主动金额、selection/request identity 及取消状态；动态 import 返回后也需复核。
- executable snapshot、展示缓存、Route/Rate 与税率 evidence 职责不同，不互相冒充。
- 数据库升级不能误删仍使用的 store；已退役的内盘聚合 store 不再创建或读取。静态内容使用 IndexedDB，旧 localStorage 缓存由既有 key 白名单清理，不再搬迁。相同余额/价格值保留对象身份。

## 重要的已修复陷阱

| 触发条件 | 应复用的处理 |
| --- | --- |
| 换向同一事件中先清空被动报价再交换 | 金额控制器使用点击时快照，不读取被清空后的 state |
| 切币后旧请求完成，或首次加载校验模块 | 以当前异步上下文和最新编辑值决定写回，不能覆盖新草稿 |
| 页面频繁更新但 quote identity 不变 | 稳定 scheduler 与 ref 读取最新状态，不取消重启所有请求 |
| 仅想拆小文件却增加静态依赖 | 比较实际 chunk 闭包和首笔报价瀑布，不用文件行数判断性能 |
| 榜单缓存后切链再购买 | 缓存显示数据但回调读取最新上下文，避免闭包绑定旧链 |
| 共用页面隔离测试与生产链配置不同 | 页面与钱包流程使用测试专用报价源；`production-swap-engines.test.ts` 独立验证七条链的新模式注册，测试 fixture 不进入生产代码 |

## 验证

- `quote-runtime-boundary.test.ts` 保护报价入口的加载隔离，ABI 完整性测试使用版本化 references。
- `check:first-screen-runtime` / `report:bundle` 验证产物闭包；不要仅凭 import 行或 chunk 名判断。
- 持续使用现有金额、提交、Solana 生命周期和 UI 回归；一次性测量结果用于当次交付，历史由 Git 保存，不追加到长期上下文。
