# MuskSwap 代币榜单、导航图标与交易记录入口设计

更新时间：2026-07-14

状态：已完成实施与验收；实施记录见 `docs/plans/archive/completed/2026-07-12-w-token-ranking-navigation-and-records.md`。

后续状态：本文档在 2026-07-12 确认的交易记录占位页范围，已由 `docs/superpowers/specs/2026-07-13-transaction-records-page-design.md` 及其实施计划替代；下文保留当时的历史范围与结论，其余榜单和导航设计继续有效。

## 1. 目标与范围

本期在既有 EVM 与 Solana Swap 页面中完成以下展示能力：

- 使用用户提供的新 SVG 替换 K 线工具图标；
- 为“交易”“流动性”导航增加图标；
- 增加“交易记录”导航及 EVM、Solana 共用的占位页面；
- 在 K 线工具按钮旁增加“代币榜单”显示开关；
- 把已经接入静态数据体系但尚未展示的分链代币榜单接入 Swap 页面；
- 支持榜单详情弹窗和“立即购买”快捷操作。

本期不实现真实交易记录接口、不改变 Swap 交易系统、不改变 RouteFi、Handler、报价、提交、gas 或钱包逻辑。

## 2. 已确认交互规则

1. 代币榜单不是弹层入口，而是与 Banner 类似的 Swap 外部组件。
2. PC 端榜单位于 Swap 卡片左侧；移动端位于 Swap 卡片下方。
3. 工具栏榜单图标只控制榜单组件显示或隐藏；榜单默认显示，选择持久化。
4. 榜单卡片本身不整体响应点击。卡片中的简介摘要是详情入口，“立即购买”是独立交易入口。
5. 简介最多显示两行；没有简介时用“查看代币详情”作为入口文案。
6. 点击简介打开详情弹窗，展示完整描述、合约地址和可用社交链接。
7. 点击“立即购买”统一使用当前生态主币作为输入币、榜单代币作为输出币：EVM 使用当前链原生币（BSC 为 `BNB -> token`），Solana 为 `SOL -> token`。
8. 快捷购买成功设置币对后清空旧金额和报价并滚动回 Swap 卡片；用户重新输入金额后才由现有流程询价，不自动填金额、不签名、不发送交易。
9. 交易记录页面在 EVM 与 Solana 下使用同一展示组件；未来请求只通过 `chainId` 区分数据，BSC 为 `56`，Solana 沿用 `-1`。

## 3. 数据边界

### 3.1 榜单数据

榜单继续遵守 `docs/backend/static-json-data-backend-integration.md` 的 token ranking v1 契约，不另建页面私有数据格式。展示字段包括：

- `address`、`logoUrl`、`symbol`；
- `status`：`pending_launch`、`launched`、`presale`；
- `description`、`visible`；
- 可选 `isInternal`、`twitterUrls`、`telegramUrls`、`qqGroups`、`otherUrls`。

共享静态数据客户端补齐按 `chainId` 获取榜单的能力，并复用现有 Manifest、SHA-256、last-known-good 缓存、超时、并发合并和安全 URL 校验。榜单选择器只返回 `visible=true` 且存在于当前链可见 token list 的项目，保持 JSON 数组顺序，不在前端重新排名。

测试阶段继续以 `/testResources/manifest.json` 为入口，为 `56` 和 `-1` 的榜单各补充若干当前代币列表中真实存在的测试项，避免空数组。两条链可复用相同展示结构和文案，但地址、头像路径及可购买 token 必须属于各自链。Manifest 中的 version、内容 hash 和内容寻址文件名必须同步重算，不能直接修改已发布 hash 文件内容。

### 3.2 请求参数

榜单资源通过 Manifest 的 `resources.tokenRankings.<chainId>` 选择，不把所有链榜单一次加载。交易记录页面本期不发请求，但组件和未来数据适配器以 `chainId` 为唯一链参数，避免复制 EVM、Solana 页面。

### 3.3 降级

- 加载中显示与最终卡片尺寸接近的骨架，不阻塞 Swap。
- fresh、cached 或 stale 快照都可展示；缓存回退不额外打断用户。
- 无数据时显示紧凑空状态，不生成伪造排名。
- 请求、schema 或 hash 失败时显示可重试错误状态，Swap、Banner 和交易流程继续工作。
- 图片失败时使用现有代币头像 fallback。

## 4. 组件与状态设计

### 4.1 共享榜单组件

新增链无关的共享组件组合：

- `TokenRankingPanel`：标题、加载/空/错误状态及榜单网格；
- `TokenRankingCard`：头像、币符、缩略地址、复制、状态、两行摘要和购买按钮；
- `TokenRankingDetailModal`：完整详情和外部链接；
- `useTokenRankingVisibility`：默认 `true` 的持久化显示偏好。

组件只消费已经校验和解析后的展示模型，不直接依赖 EVM/Solana SDK、钱包或报价实现。页面适配层负责提供 `chainId`、主币、当前 token registry、币对设置回调及滚动目标。

显示偏好使用项目 `w` namespace 的全局 key，例如：

```text
w.tokenRanking.visible.v1
```

该偏好是界面布局选择，EVM 与 Solana 共用；解析失败时回退为显示，不做复杂迁移。

### 4.2 响应式布局

DOM 顺序保持 `Banner -> Swap -> Ranking`，确保移动端自然按 Swap 后、榜单前后逻辑阅读。桌面通过 CSS Grid area 把 Ranking 视觉移动到 Swap 左侧，不复制组件实例、不维护两套状态。

- 桌面：紧凑榜单侧栏与 Swap 卡片顶部对齐；宽度受容器限制，项目较多时在榜单内部滚动，不把 Swap 推出视口。
- 移动端：榜单占满 Swap 宽度并位于其下；卡片采用单列或按可用宽度自动排列。
- 榜单隐藏后，Swap 回到原有居中布局，不保留空列。
- Banner 继续位于主内容上方，在 EVM 和 Solana 都显示。

### 4.3 详情入口与弹窗

卡片简介区域使用两行截断、轻微主题底色和方向提示，替代独立“查看详情”按钮。简介区域采用真正的 `button` 语义，避免把整卡变成嵌套交互元素。

详情弹窗复用项目已有 Dialog/Modal 模式，支持：

- 关闭按钮、遮罩关闭和 `Escape`；
- 打开时聚焦管理、关闭后焦点回到触发摘要；
- 完整地址复制并调用统一全局提示；
- Twitter/X、Telegram、QQ 群及其他链接按存在性展示；
- HTTPS 外链使用新窗口并带 `noopener noreferrer`；
- `description` 按纯文本及换行展示，不使用 `dangerouslySetInnerHTML`。

### 4.4 立即购买

榜单组件只发出所选榜单项，不直接操作生态状态。页面适配器执行：

1. 从当前 token registry 按链规则查找榜单地址；
2. 若不存在或链不匹配，保持原币对并使用统一提示告知不可购买；
3. 选择当前生态默认主币作为 input，榜单 token 作为 output；
4. 通过已有币对选择/规范化入口更新状态，清理旧 quote、finalQuote 和 readiness；
5. 关闭详情弹窗（若从弹窗扩展触发）、滚动并聚焦 Swap；
6. 金额保持为空；用户下一次输入金额后由现有 effect 重新询价。

不得绕开 RouteFi 常用代币锚点策略；EVM 原生币和 SOL 都必须来自各生态现有默认主币定义，不在榜单组件内写死地址。

## 5. 图标与导航

用户提供的中文源文件只作为设计输入，不在生产代码中直接引用。实施时复制并重命名到稳定英文路径，例如：

```text
public/assets/icons/chart.svg
public/assets/icons/nav-swap.svg
public/assets/icons/nav-liquidity.svg
public/assets/icons/token-ranking.svg
public/assets/icons/nav-transactions.svg
```

导航和工具按钮用主题 `currentColor`/mask 方式着色，保留 hover、active、focus 和禁用状态；不依赖 SVG 内写死的紫色、黑色或白色。图标必须有隐藏文本或可访问名称，不能成为单独的无标签点击目标。

`AppRouteId` 增加 `transactions`。导航元数据增加图标标识，EVM Header 与共享 Solana Header 使用同一元数据渲染：

- EVM：交易、流动性、交易记录；
- Solana：交易、交易记录；
- Solana 不显示当前不支持的流动性入口。

交易记录使用共享占位页面，当前只显示标题和“功能建设中”状态，不伪造记录、不发网络请求。路由刷新、浏览器前进后退和未知路由回退继续遵守现有 router 规则。

## 6. 国际化与可访问性

所有新标题、状态、操作、错误和空状态使用现有 i18n，不在组件内硬编码中文。至少覆盖项目现有语言集合，并通过缺失/冗余 key 检查。

状态不能只靠颜色表达；复制、详情、购买、榜单开关和关闭按钮都有可访问名称。键盘可以依次访问摘要、复制、购买和弹窗内容；移动端触控目标遵守项目现有最小尺寸。

## 7. 历史代码清理

- 删除被新资源替换的 K 线内联 SVG 和只为旧图标存在的样式。
- 若此前已创建榜单弹层或临时入口，移除其组件、状态、props、i18n 和测试，不保留双实现。
- 榜单数据访问统一进入共享 static-data 模块，不在 EVM/Solana 页面各写一套 fetch/schema/cache。
- 导航图标统一由 route metadata 驱动，不在两个 Header 内按 route id 重复条件判断。
- 更新旧静态数据设计文档中的“榜单不创建 UI”状态说明，标记该限制已由本设计解除；保留历史设计背景，不改写当时已确认的基础设施结论。

## 8. 测试与验收

### 8.1 单元与组件测试

- token ranking v1 合法/非法字段、chainId、version、hash、缓存和选择器；
- 测试 Manifest 与两条链榜单 payload 的内容寻址一致性；
- 默认显示、隐藏/恢复和损坏 localStorage 回退；
- 加载、空、错误、stale、图片失败状态；
- 摘要两行截断、无简介 fallback、卡片空白不打开弹窗；
- 详情弹窗字段缺省、链接安全、复制、键盘及焦点恢复；
- EVM 购买生成 `BNB -> token`，Solana 生成 `SOL -> token`，错误地址不改变当前币对；
- PC/移动端只有一个榜单实例，隐藏后不保留布局空位；
- 路由、Header 导航图标、Solana 导航子集和交易记录占位页；
- 旧榜单弹层及旧 K 线图标引用搜索结果为零。

### 8.2 自动化门槛

```text
pnpm run test:unit
pnpm run check:i18n
pnpm run build
pnpm run check:first-screen-runtime
pnpm run check
```

### 8.3 浏览器验收

使用用户已打开的 Chrome 标签页完成 no-tx 验收：

- BSC 与 Solana 均能展示 Banner 和对应 chainId 榜单；
- 桌面榜单在左，移动端榜单在下；
- 工具按钮切换及刷新后持久化正确；
- 详情、复制、外链和关闭交互正常；
- “立即购买”只重置币对并重新询价，不请求签名、不广播交易；
- 交易记录入口和占位页面在两种生态中可导航；
- 浅色/深色主题下所有新图标和组件可辨识。

## 9. 非目标

- 不实现真实交易记录接口、筛选、分页或详情；
- 不新增状态管理、请求、schema 或 UI 依赖；
- 不修改合约、RouteFi、Handler、报价或交易提交行为；
- 不支持榜单拖拽排序或前端自行计算排名；
- 不让榜单 JSON 覆盖 token registry 中已校验的核心 metadata；
- 不自动发起购买交易。
