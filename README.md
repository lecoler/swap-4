# MuskSwap

MuskSwap 是使用 Preact、TypeScript 和 Vite 构建的静态 Web3 前端，包含 EVM、Solana 兑换、EVM V2/V3 流动性管理和交易记录。BSC Swap 使用 Unified，其他 EVM 使用各链 RouteFi，Solana 使用独立交易体系；仓库注册七条 EVM 链及 Solana。AI 开始任务先读 [`AGENTS.md`](AGENTS.md) 和 [`docs/README.md`](docs/README.md)，当前实现与发布边界见 [`docs/project-status.md`](docs/project-status.md)。历史计划与验收过程通过 Git 追溯。生产站点不依赖自建报价或签名后端。

## 本地开发

项目使用 Node.js 24.22.1（见 `.nvmrc`）和仓库声明的 `pnpm@11.9.0`。安装或切换运行时后，用 `node --version`、`pnpm --version` 核对实际版本；依赖仍按锁文件安装。

```bash
pnpm install
pnpm run dev
```

生产应用始终从当前部署站点的 origin 读取静态数据：部署在
`https://app.muskswap.club` 时读取
`https://app.muskswap.club/manifest.json`，部署在
`https://muskswap.club` 时读取 `https://muskswap.club/manifest.json`。同一份生产产物
不再固化静态数据域名。开发服务器仍可通过 `VITE_STATIC_DATA_BASE_URL` 显式覆盖；
仓库内 `tests/fixtures/static-data` 通过只读的 `/testResources/**` 路径保留给单元测试
和本地联调，生产构建不会包含这些测试文件。

开发服务器启动前会先校验 RPC 配置。生产构建使用：

```bash
pnpm run build
```

构建会先运行完整单元/组件回归，再依次完成静态资源预算、CSS/交互兼容、TypeScript、Vite、内部 RPC 泄漏和首屏 runtime 边界检查，并将生产产物保留在 `dist`；任一测试或门禁失败都会停止构建。该命令不会自动生成或移动 ZIP。

需要发布压缩包时，直接执行：

```bash
pnpm run package:zip
```

`package:zip` 会先按打包机器本地日期更新 `public/version.json`：版本格式为
`vyyyyMMdd.N`，同一天从 `1` 开始逐次递增，日期变化后重置为 `1`。随后执行完整生产
构建，把产物压缩为 `视频-vyyyyMMdd.N.zip`，校验 ZIP 根目录的 `index.html` 与
`version.json` 及其版本一致，再移动到 `D:\LAN Sharing\www\musk-4`，最后通过 Telegram
Bot 把 ZIP 推送到指定频道。普通 `build` 只复制当前版本文件，不会递增版本；只有
`package:zip` 依赖 Windows PowerShell、本机发布目录与 `.env.development` 中的 Bot 配置。

Telegram 文件 caption 会按 Git 日志倒序列出“上次成功推送 Commit（不含）到当前 HEAD（含）”
的短 Commit ID 与提交标题，当前 HEAD 对应的最新非文档提交始终位于最前面；标题以 `docs`、`doc`
或`文档`类型开头的提交会从发包描述过滤，但成功分发后的检查点仍推进到当前 HEAD，避免下次重复扫描。
成功后才把检查点写入发布目录的
`.telegram-release-state.json`；上传失败时命令返回失败、保留已经生成的 ZIP 且不推进检查点。
首次分发没有检查点，只附带最近 20 条提交作为基线。Telegram Bot API 的普通上传上限为
50 MB，caption 超过 1024 字符时会明确标记并截断；未提交的工作区改动不会出现在更新说明中。

生产产物固定部署在域名根路径 `/`。Web 服务器必须把 `/swap`、`/liquidity`、`/transactions` 及其尾斜杠形式回退到根目录 `index.html`，并在相同 origin 提供 `/manifest.json` 与 `/data/**`；Vite 资源统一使用 `/assets/**` 根路径，因此多个部署域名可共用同一份 ZIP，不得把产物直接挂在子目录。

## 环境变量

生产构建不需要配置静态数据域名。本地开发覆盖和本机发布分发均通过
`.env.development` 配置，可从 `.env.example` 复制所需字段：

```dotenv
VITE_STATIC_DATA_BASE_URL=/testResources
TELEGRAM_BOT_TOKEN=replace_with_botfather_token
TELEGRAM_CHANNEL_ID=@replace_with_channel
```

| 变量 | 是否必填 | 作用 |
| --- | --- | --- |
| `VITE_STATIC_DATA_BASE_URL` | 否 | 仅用于开发服务器配置静态数据根地址；未设置时禁用开发环境静态数据，可配置为 `/testResources` 或 HTTPS 远端地址。生产构建忽略该变量并始终使用当前部署站点 origin。 |
| `TELEGRAM_BOT_TOKEN` | 仅 `package:zip` 必填 | BotFather 签发的 Bot Token；只由本机 Node 发布脚本读取，不得添加 `VITE_` 前缀。 |
| `TELEGRAM_CHANNEL_ID` | 仅 `package:zip` 必填 | 目标频道的 `@channel_username` 或数字 Chat ID（通常为 `-100...`）；Bot 必须已加入频道并具备发布消息权限。 |

开发覆盖地址支持 HTTPS 绝对 URL、同域根相对路径，以及 `http://localhost`、
`http://127.0.0.1` 或 `http://[::1]`。地址不能包含用户名、密码、查询参数或 hash，
末尾 `/` 会自动移除。

所有 `VITE_` 变量都会被打入浏览器产物，禁止在其中填写私钥、Token、RPC 密钥或其他秘密。
Telegram Token 必须使用不带 `VITE_` 的名称，发布脚本不会输出 Token，也不会把它写入 ZIP、
Git 检查点或前端构建。GoPlus 与 GeckoTerminal 使用代码内固定的公共 API 地址，不再通过环境变量覆盖。

## package.json 脚本

以下命令均在项目根目录通过 `pnpm run <脚本名>` 执行；`test` 等 pnpm 内置别名也可直接使用 `pnpm test`。

### 开发与构建

| 脚本 | 作用 |
| --- | --- |
| `dev` | 校验 RPC 配置后启动 Vite 开发服务器。 |
| `build` | 先执行全部单元/组件测试，再执行静态资源与 CSS/交互兼容检查、TypeScript 检查、Vite 生产构建、flex-gap 内容 hash 产物校验、内部 RPC 泄漏扫描和严格首屏边界检查；产物保留在 `dist`，不生成 ZIP。 |
| `package:zip` | 校验 Telegram Bot 配置，按本地日期递增版本，执行完整生产构建，命名/校验 ZIP、移动到发布目录并推送到指定频道；只有全部推送成功才推进 Git 检查点。 |
| `preview` | 在 `0.0.0.0` 启动 Vite 生产产物预览服务。 |
| `measure:first-screen` | 使用 Playwright 测量首屏加载；默认访问 `http://127.0.0.1:4173/`，可用 `FIRST_SCREEN_URL` 覆盖，结果写入 `.tmp/first-screen-load-latest.json`。 |
| `measure:first-quote` | 在 Fast/Slow 4G 与 CPU 限速下输入真实金额，测量首笔当前上下文报价、CTA 稳定时间及其与 Post-LCP 后台请求的重叠；可用 `FIRST_QUOTE_PROFILE`、`FIRST_QUOTE_RUNS` 定向执行，结果写入 `.tmp/first-quote-load-latest.json`。 |
| `report:bundle` | 分析 Vite 模块图和 gzip 体积，报告写入 `.tmp/bundle-report-latest.json`。 |

### RPC 配置

| 脚本 | 作用 |
| --- | --- |
| `rpc:add` | 交互式录入并验证生产或内部开发 EVM RPC 节点。 |
| `rpc:verify` | 联网复核已配置 RPC 的链 ID、连通性和能力；可按脚本参数选择写回或包含内部节点。 |
| `check:rpc-config` | 执行本地 RPC 配置结构校验，`dev` 和完整检查都会调用。 |
| `check:internal-rpc-leak` | 扫描生产构建，阻止内部 RPC URL 或密钥进入 `dist`。 |

### 代码质量与测试

| 脚本 | 作用 |
| --- | --- |
| `lint` | 使用 ESLint 检查整个仓库，任何 warning 都会失败。 |
| `lint:fix` | 执行 ESLint 自动修复。 |
| `test` | `test:unit` 的快捷入口。 |
| `test:unit` | 使用 Vitest 运行全部单元与组件测试。 |
| `test:e2e` | 使用 Playwright 运行端到端测试。 |
| `check:static-assets` | 检查公开图片的尺寸、字节预算，并阻止测试资源进入公开目录。 |
| `check:css-compat` | 扫描 CSS 回退、旧 WebKit 前缀与关键控件 ARIA 状态，阻止旧设备视觉/交互回归。 |
| `check:flex-gap-build` | 构建后核对 flex-gap fallback 的内容 hash 文件名、HTML 引用、产物字节及无 hash 旧文件缺席。 |
| `check:prod-logs` | 扫描构建产物，阻止开发日志和调试标记进入生产包。 |
| `check:i18n` | 校验英文 key 及简中、繁中翻译模块的一致性。 |
| `check:first-screen-runtime` | 严格校验首屏 chunk、CSS、SDK 和跨生态静态依赖预算。 |
| `check` | 依次执行 lint、RPC、国际化、生产构建及生产日志检查；单元/组件测试由 `build` 统一执行一次，不会重复运行，也不会生成或移动 ZIP。 |
| `check:full` | 在 `check` 基础上继续运行全部 E2E 测试，作为发布前完整门禁。 |

### Handler 合约工具

| 脚本 | 作用 |
| --- | --- |
| `validate:handler-price` | 编译并只读验证 RouteFi Handler 的价格能力和部署兼容性。 |
| `validate:handler-tax` | 编译并验证 Handler 测税路线、提取接口及相关链上约束。 |
| `validate:handler:bsc:price` | 从 `ca/bsc` 编译并只读验证现有 BSC Handler 的价格能力。 |
| `validate:handler:bsc:cheese:candidate` | 编译 Cheese Handler 候选，并通过 BSC `eth_call/state override` 验证六个固定样本、kind `4`、科学计数现价和官方双向报价；不签名、不广播。 |
| `validate:handler:bsc:cheese -- --handler <地址>` | 新 Handler 部署后，对指定 EIP-55 地址的真实 runtime 执行同一组 Cheese 只读验收。 |
| `validate:handler:bsc:security:candidate` | 验证现有 BSC Handler 的 ABI、runtime、测税与提款安全向量；设置部署地址环境变量时同时核对链上可执行 runtime。 |
| `validate:handler:bsc:v2-routing` | 编译独立 V2RoutingHandler，验证三个方法 ABI、runtime 大小、安全 Harness，并用当前 BSC Token List 试点代币执行 state-override 路由验证。 |
| `validate:handler:bsc:v2-usd-price` | 用当前 BSC Token List、Router/Factory/Pair 和 BNB/USD Oracle 只读验证 V2 Token/USD reserve spot。 |
| `validate:handler:bsc` | 顺序执行现有 BSC Handler、Cheese 候选与独立 V2RoutingHandler 的全部部署前门禁；不签名、不广播。 |
| `validate:pgp:candidate` | 只读验证三个 PGP RPC 的 CORS、Chain ID、Batch、legacy Gas、合约 runtime/codehash、BTCD ProxyAdmin、Factory/Pair、最低流动性和交叉偏差；不签名、不广播交易。 |
| `validate:xlayer:candidate` | 使用 `XLAYER_ANKR_RPC_URL` 与 X Layer 官方 RPC 在固定区块复核地址、runtime、非代理槽、Token、RouteFi、五个 V2、官方 Uniswap V3 合约/四档费率/LP PositionManager、Oracle、Sequencer、Gas、CORS 与 Batch；不签名、不广播交易。 |
| `validate:handler:base:price` | 编译 Base internal-anchor Handler，并通过 `eth_call/stateOverride` 验证内部寻路、pool spot 优先与 quote-estimate 回退。 |
| `validate:handler:base:price:candidate` | `validate:handler:base:price` 的部署前兼容别名。 |
| `validate:handler:base:security` | 验证 Base Handler ABI、部署交易、creation/runtime、非代理槽、owner/提款保护、余额与主网只读测税。 |
| `validate:handler:base:funded` | 在完整 Base 安全门禁基础上要求新部署地址具有精确 `0.0001 ETH` 样本。 |
| `validate:handler:base` | 顺序执行 Base Handler 价格与安全门禁；不部署、不签名、不广播交易。 |
| `validate:handler:ethereum:price` | 编译 Ethereum internal-anchor Handler，并验证调用方 QuoteEngine、内部寻路、pool spot 优先与 quote-estimate 回退。 |
| `validate:handler:ethereum:price:candidate` | `validate:handler:ethereum:price` 的部署前兼容别名。 |
| `validate:handler:ethereum:security` | 验证 Ethereum Handler ABI、部署交易、creation/runtime、非代理槽、owner、提款、余额与 Route 测税。 |
| `validate:handler:ethereum` | 顺序执行 Ethereum Handler 的价格与安全门禁；不部署、不签名、不广播交易。 |
| `validate:handler:ethereum:funded` | 在完整安全门禁基础上要求部署地址具备精确预充值样本，并验证真实余额三阶段测税前后保持不变；只读、不签名、不广播交易。 |
| `validate:handler:arbitrum:price:candidate` | 在 PublicNode 与 Arbitrum 官方 RPC 编译并只读验证 Arbitrum internal-anchor 候选、pool spot、quote-estimate 和 Sequencer 门禁。 |
| `validate:handler:arbitrum:security:candidate` | 验证 Arbitrum 候选 ABI、依赖、双 RPC runtime、RouteFi、Harness 和 state override 三阶段测税。 |
| `validate:handler:arbitrum:security` | 部署记录存在后核对真实 Arbitrum Handler 部署交易、creation/runtime、owner、非代理槽与只读测税。 |
| `validate:handler:arbitrum:funded` | 在完整 Arbitrum 安全门禁基础上要求精确 `0.0001 ETH` 样本并执行真实余额三阶段测税。 |
| `validate:handler:pgp:price:candidate` | 编译并以 state override 验证 PGP 的 BTCD stable-anchor、Proxy 漂移、最低流动性、Pair 关系和三池交叉偏差门禁。 |
| `validate:handler:pgp:security:candidate` | 验证 PGP Handler ABI、依赖 runtime、安全 Harness、固定 `10 PGA` 路线测税和 owner 提款保护。 |
| `validate:handler:pgp:security` | 在候选安全门禁基础上验证 PGP 部署与充值交易、creation/runtime、owner、非代理槽、精确余额、部署后 stable-anchor 价格和真实三阶段测税。 |
| `validate:handler:pgp:funded` | 要求 PGP Handler 已记录精确 `10 PGA` 充值，并执行真实余额买入/卖出/转账三阶段测税。 |
| `validate:handler:pgp` | 顺序执行 PGP Handler stable-anchor 与 funded 完整门禁；不部署、不充值、不签名、不广播交易。 |
| `validate:handler:xlayer:price:candidate` | 在 Ankr 与 X Layer 官方 RPC 编译并以 state override 验证 internal-anchor、Oracle、Sequencer、V2 pool spot 与 Algebra quote-estimate 回退。 |
| `validate:handler:xlayer:security:candidate` | 验证 X Layer Handler ABI、链级依赖、双 RPC runtime、安全 Harness、V2/Algebra 同池反向路线和 `0.001 OKB` 三阶段测税。 |
| `validate:handler:xlayer:security` | 用户部署后核对 X Layer Handler 部署交易、creation/runtime、owner、非代理槽与只读测税。 |
| `validate:handler:xlayer:funded` | 用户充值后要求精确 `0.001 OKB` 样本，并执行真实余额买入/卖出/转账三阶段测税。 |
| `validate:handler:xlayer` | 顺序执行已部署 X Layer Handler 的 internal-anchor 与 funded 完整门禁；不部署、不充值、不签名、不广播交易。 |
| `test:handler-withdraw` | 使用 Node Test Runner 测试 Handler BNB 提取脚本的配置与保护逻辑。 |
| `test:handler:bsc-withdraw` | `test:handler-withdraw` 的 BSC Workspace 明确命名入口。 |
| `test:handler:base-withdraw` | 测试 Base 外部部署地址配置以及 ETH/ERC-20 提款脚本的双重地址确认保护。 |
| `test:handler:ethereum-withdraw` | 测试 Ethereum 外部部署地址配置以及 ETH/ERC-20 提款脚本保护。 |
| `test:handler:arbitrum-withdraw` | 测试 Arbitrum 外部部署地址配置以及 ETH/ERC-20 提款脚本保护。 |
| `test:handler:pgp-withdraw` | 测试 PGP 空/外部部署记录以及 PGA/ERC-20 提款脚本的双重地址确认保护。 |
| `test:handler:xlayer-withdraw` | 测试 X Layer 空/外部部署记录以及 OKB/ERC-20 提款脚本的双重地址确认保护。 |
| `test:handler-withdraw-batch` | 测试 Handler 旧主币迁移记录、已完成的 BSC Cheese 提取项、native-only 参数、防重放状态与批量执行源码锁。 |
| `withdraw:handler-bnb` | 读取 `ca/bsc/.env`，校验 BSC、合约、owner 和显式确认后发送 `withdrawAllBNB` 交易。该命令会产生真实链上写入，只能由合约 owner 谨慎执行。 |
| `withdraw:handler:base` | 只从 `ca/base/.env` 读取 Base RPC 与 owner 私钥，从版本化外部部署记录读取 Handler 地址；完成链、bytecode、owner、余额与模拟校验后发送提款交易。 |
| `withdraw:handler:ethereum` | 只从 `ca/ethereum/.env` 读取 Ethereum RPC 与 owner 私钥，从版本化部署记录读取 Handler 地址；完成链、bytecode、owner、余额与模拟校验后才允许发送提款交易。 |
| `withdraw:handler:arbitrum` | 只从 `ca/arbitrum/.env` 读取 Arbitrum RPC 与 owner 私钥，从版本化部署记录读取 Handler 地址；完成链、bytecode、owner、余额与模拟校验后才允许发送提款交易。 |
| `withdraw:handler:xlayer` | 只从 `ca/xlayer/.env` 读取 X Layer RPC 与 owner 私钥，并要求对已验收 Handler/token 地址逐项确认；该命令会产生真实链上写入。 |

## 推荐验证

普通开发至少运行：

```bash
pnpm run lint
pnpm run test:unit
```

发布前运行：

```bash
pnpm run check:full
```

更详细的开发规则、性能预算、RPC 管理和业务约束见 [`docs/README.md`](docs/README.md)。
