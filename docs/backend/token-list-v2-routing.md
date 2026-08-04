# 后端 Token List `v2Routing` 发布契约

更新时间：2026-08-04

状态：已由后端实现并完成前端联调与人工验收。本文件是 EVM 子母代币 V2
路由字段的持续发布契约；首个落地链为 BSC，同时包含后续维护所需的通用静态
数据发布约束，不依赖其他仓库文件。

## 1. 通用静态数据发布约束摘要

- BSC 使用 `chainId=56`，Token List 内容文件使用
  `/data/token-list/56.<sha256>.json`。
- JSON 使用 UTF-8、无 BOM；`updatedAt` 使用 UTC
  `YYYY-MM-DDTHH:mm:ssZ`；URL 使用站点根相对路径。
- 内容文件以最终响应字节的小写 SHA-256 命名，使用
  `Cache-Control: public, max-age=31536000, immutable`，禁止原地覆盖。
- `/manifest.json` 使用稳定路径和短缓存。BSC Token List entry 必须包含
  `version/hash/url`，并与 payload version、真实响应字节 hash 和文件路径一致。
- 发布顺序固定为：校验源数据 → 生成并上传内容对象 → 从真实入口复核内容对象 →
  读取当前 Manifest/ETag → 合并目标 entry → 使用 `If-Match` 条件写入 →
  从真实入口复核完整引用链。
- Manifest 更新必须保留其他链和其他资源；遇到 `409/412` 时重新读取、合并和全量校验，
  禁止无条件覆盖。
- 回滚只把 BSC Token List entry 指向已验证的历史内容对象，并生成新的 Manifest
  `revision/updatedAt`；禁止直接恢复整份旧 Manifest。
- 发布工具至少提供 validate、dry-run、publish、verify 和 rollback，并记录操作者、
  资源版本/hash、Manifest ETag/VersionId 和时间。
- 内容请求应在 8 秒内响应，Content-Type 为
  `application/json; charset=utf-8`；真实 CDN 响应必须纳入发布验收。

## 2. 字段与发布目标

后端管理端需要允许运营人员为任意 EVM Token List 中的某个代币配置：

- 一个同时用于询价、授权和交易的 V2-compatible Router 合约地址；
- 一个或多个母币地址。

Router 和母币列表必须完整写入 Token List JSON。Router 不使用品牌白名单，
由后台管理员录入和维护，并通过内容寻址文件交付。`routerAddress` 不得只支持询价；
同一地址必须同时具备第 5.1 节冻结的 Exact Input 与 Exact Output 交易方法。

## 3. 版本策略

- Token List `schemaVersion` 是可选正整数元数据，前端不按具体版本号准入或决定功能。
- Manifest 自身无需因本字段单独升级；仍按当前 Manifest schema 和 entry 规则发布。
- Token List entry `version/hash/url` 和 Manifest `revision/updatedAt` 必须随内容变化更新。
- 普通 token 可以省略 `v2Routing`。
- 任意 EVM Token List 都可以发布 `v2Routing`；Solana 不得发布该 EVM 专用字段。
- `v2Routing` 存在只声明候选路由 metadata，不代表当前链已经启用功能；是否可用由前端
  链级新 Handler 配置与合约返回状态决定。
- 首次发布 `v2Routing` 必须纳入正式变更窗口，联调环境验收通过后才允许提升生产
  Manifest entry。

## 4. JSON 结构

### 4.1 可直接理解的模板

下面是字段模板，尖括号内容不是可发布地址：

```json
{
  "schemaVersion": 2,
  "chainId": 56,
  "version": "2026-07-26.1",
  "updatedAt": "2026-07-26T08:00:00Z",
  "tokens": [
    {
      "address": "<EIP-55 子币合约地址>",
      "symbol": "CHILD",
      "name": "Child Token",
      "decimals": 18,
      "logoUrl": "/data/token-icons/56/<64位小写SHA-256>.webp",
      "visible": true,
      "v2Routing": {
        "routerAddress": "<EIP-55 V2 Router合约地址>",
        "additionalBaseAddresses": [
          "<EIP-55 母币合约地址>"
        ]
      }
    },
    {
      "address": "<与上方母币完全一致的EIP-55地址>",
      "symbol": "BASE1",
      "name": "Routing Base Token",
      "decimals": 18,
      "visible": false
    }
  ]
}
```

`v2Routing` 对象存在即表示该 token 是子币，不另设 `isChild` 或 `enabled` 字段。
后台管理端可以提供启用开关，但关闭时必须在发布 JSON 中整体省略 `v2Routing`，
不能发布半配置对象。

### 4.2 新增字段

| 字段 | 类型 | 必填 | 规则 |
| --- | --- | --- | --- |
| `token.v2Routing` | object | 否 | 任意 EVM Token List 允许；存在表示候选子币 V2 路由 metadata，不保证当前链 Handler 支持 |
| `v2Routing.routerAddress` | string | 是 | 非零、完整 42 字符 EIP-55 地址；同一地址用于 quote/approve/swap，管理员手动确认第 5.1 节全部必需方法 |
| `v2Routing.additionalBaseAddresses` | string[] | 是 | 1–8 项；完整 EIP-55 地址；大小写不敏感去重；顺序不表示优先级 |

`v2Routing` 只允许 `routerAddress` 和 `additionalBaseAddresses` 两个 key。
第一版不发布以下字段：

- Router label、图标或排序；
- Factory、Pair、fee、slippage；
- RouteFi Adapter、venue 或 routeHash；
- 实时价格、流动性、税率或风险；
- exact input/output 开关；
- 缓存、运行时状态或功能开关。

这些运行时数据不得固化到 Token List。后台只能声明 Router 已通过本文规定的只读能力校验，
不能把该校验结果表述为 Handler 支持、交易可执行性或流动性保证。

## 5. 地址和引用校验

### 5.1 Router

第一版要求 `routerAddress` 是询价、授权 spender 和交易提交的同一个合约地址，并至少提供
以下标准 V2 方法：

```solidity
function WETH() external view returns (address);

function getAmountsOut(
    uint256 amountIn,
    address[] calldata path
) external view returns (uint256[] memory amounts);

function getAmountsIn(
    uint256 amountOut,
    address[] calldata path
) external view returns (uint256[] memory amounts);

function swapExactETHForTokensSupportingFeeOnTransferTokens(
    uint256 amountOutMin,
    address[] calldata path,
    address to,
    uint256 deadline
) external payable;

function swapExactTokensForETHSupportingFeeOnTransferTokens(
    uint256 amountIn,
    uint256 amountOutMin,
    address[] calldata path,
    address to,
    uint256 deadline
) external;

function swapExactTokensForTokensSupportingFeeOnTransferTokens(
    uint256 amountIn,
    uint256 amountOutMin,
    address[] calldata path,
    address to,
    uint256 deadline
) external;

function swapETHForExactTokens(
    uint256 amountOut,
    address[] calldata path,
    address to,
    uint256 deadline
) external payable returns (uint256[] memory amounts);

function swapTokensForExactETH(
    uint256 amountOut,
    uint256 amountInMax,
    address[] calldata path,
    address to,
    uint256 deadline
) external returns (uint256[] memory amounts);

function swapTokensForExactTokens(
    uint256 amountOut,
    uint256 amountInMax,
    address[] calldata path,
    address to,
    uint256 deadline
) external returns (uint256[] memory amounts);
```

Router 方法由后台管理员手动检查。管理员应通过可信区块浏览器的已验证 ABI 或项目官方 ABI，
确认 Router 包含上述完整方法签名并记录 `WETH()` 返回值。后端不发起测试路径调用、
不扫描合约 bytecode，也不检查 Factory、流动性、Pair、价格或路径调用结果。前端和
Handler 仍须在运行时校验 Router runtime 与返回数据；只有 Native 输入/输出时才要求
`WETH()` 与 BSC wrapped native 一致。后台人工确认不能代替运行时门禁。

Router 不做品牌白名单。后台管理员有权利和义务维护 Router 配置，负责确认目标网络、
地址来源和合约可信度；这些管理责任不通过额外的代码限制或 Router 白名单替代。

### 5.2 母币

母币是后台为当前子币补充的询价基本代币。在运行时，Handler 会把这些地址与前端提供的
当前链常用代币合并、按地址去重为同一个询价基本代币组；相同地址只保留一个，不区分来源，
也不存在 common token 或 additional Base 的保留优先级。具体 2 hop/3 hop 候选组合与
Handler 资源上限由 Handler 专题另行冻结。它不表示所有权关系，也不要求属于常用代币。

每个 `additionalBaseAddresses` 项必须：

- 非零且不是当前子币自身；
- 存在于同一份 BSC Token List `tokens` 中；
- 具有合法 symbol、decimals 和地址；
- 不要求 `visible=true`，允许只作为路由中间币；
- 不得重复；
- 不得跨链引用；
- 不得通过母币记录递归展开另一套母币配置。

母币自身可以同时是另一个子币，但当前子币寻路只读取直接配置的一层
`additionalBaseAddresses`，不会递归合并母币的母币。

母币数组顺序不表示路径优先级，所有配置项均作为候选母币。后台应在大小写不敏感去重后，
按地址的小写值升序输出，避免同一配置仅因顺序变化生成新的 payload hash。

### 5.3 发布一致性

- 后端必须先解析完整 token 数组，再执行跨 token 引用校验。
- 任意一条子币配置错误时，整份候选 Token List v2 发布失败。
- 不允许静默删除错误母币或只发布部分配置。
- 地址比较大小写不敏感，最终输出使用后端验证后的 EIP-55 形式。
- 同一个子币只能出现一次，继续沿用现有 token 地址去重规则。

## 6. Router 参考值

以下仅是后台录入和测试环境的参考值，不是 Router 白名单。录入前必须确认参考 Router
同时具备第 5.1 节全部询价与交易方法；只有只读报价方法不足以通过。

### 6.1 PancakeSwap V2 Router（BSC Mainnet）

```text
0x10ED43C718714eb63d5aA57B78B54704E256024E
```

- 官方来源：[PancakeSwap v2 Addresses](https://developer.pancakeswap.finance/contracts/v2/addresses)
- BscScan：
  [PancakeSwap V2 Router](https://bscscan.com/address/0x10ED43C718714eb63d5aA57B78B54704E256024E#code)

### 6.2 Uniswap V2 Router02（BNB Chain）

```text
0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24
```

- 官方来源：[Uniswap V2 Deployments](https://developers.uniswap.org/docs/protocols/v2/deployments)
- BscScan：
  [Uniswap V2 Router02](https://bscscan.com/address/0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24#code)

后端不得因为地址与上述参考值不同就拒绝发布；新增任意 Router 时由管理员按第 5.1 节
手动确认全部 Exact Input/Exact Output 询价与交易方法是否存在。

## 7. 后台管理项

建议在 BSC 代币编辑页增加：

| 管理项 | 控件 | 校验 |
| --- | --- | --- |
| 启用 V2 子币路由 | switch | 关闭时清空草稿或不发布 `v2Routing` |
| V2 Router 地址 | address input | 非零、完整 EIP-55 地址；同一地址用于 quote/approve/swap，管理员手动确认第 5.1 节全部方法 |
| 母币列表 | 多选 + 地址搜索 | 只能选择当前 BSC Token List 中的 token，1–8 项 |
| 母币可见性 | 复用 token visible | `false` 仍允许作为路由母币 |

管理端保存草稿时可以暂时不完整，但执行 publish/dry-run 时必须满足完整 schema。
管理员对 Router 配置及方法检查结果的正确性负责；系统不自动检查方法，
也不代替管理员判断 Router 可信度、流动性和实际可成交性。

## 8. 发布数据语义

- `v2Routing` 存在且完整时，该 token 才是子币；关闭配置时整体省略该对象。
- 一个子币配置一个 Router，并可配置 1–8 个附加询价基本代币；运行时与当前链常用代币
  合并去重。
- 母币地址必须引用同一份 BSC Token List 的 token；`visible=false` 仍可作为母币。
- 母币关系只读取一层，不递归展开母币自身的 `v2Routing`。
- Router、母币数组、token 内容或顺序发生变化时，都必须生成新的 payload
  `version/hash/url` 和 Manifest `revision/updatedAt`。
- 管理员确认 Router 缺少任一标准 V2 方法时不得发布，也不得静默删除错误配置后继续发布。

## 9. 发布流程

1. 在后台为试点子币录入 Router 和母币。
2. 管理员通过可信区块浏览器的已验证 ABI 或项目官方 ABI，手动确认 Router
   存在第 5.1 节全部只读、Exact Input 与 Exact Output 交易方法，并记录 `WETH()` 返回值。
3. 执行 token list v2 schema、地址格式和跨 token 引用校验。
4. 执行 `publish token-list:56 --environment <env> --dry-run`。
5. 生成新的 payload version、UTF-8 JSON 字节和 SHA-256。
6. 上传内容寻址 JSON，不覆盖旧对象。
7. 从真实 CDN 重新下载并校验 hash、Content-Type 和 Cache-Control。
8. 使用当前 Manifest ETag 合并更新 BSC `tokenLists["56"]` entry。
9. 从真实入口读取 Manifest 和 Token List v2，确认字段、hash、版本与响应头正确。
10. 第一批只发布少量试点子币；验证发布、查询和回滚流程后再扩大配置。

## 10. 回滚

后端回滚不删除新内容对象：

1. 读取当前 Manifest 和 ETag。
2. 把 BSC token list entry 指向上一份已验证内容，不要求其 `schemaVersion` 等于特定值。
3. 生成新的 Manifest revision/updatedAt。
4. 使用 `If-Match` 条件写入。
5. 从真实入口确认 Manifest entry、历史 JSON、hash、Content-Type 和 Cache-Control 正确。

## 11. 后端测试清单

- 缺少 `schemaVersion`、历史正整数版本和未来正整数版本均按实际字段结构校验并通过。
- `schemaVersion` 为零、负数、非整数或非数字时失败。
- 普通 token 省略 `v2Routing` 通过。
- 任意 EVM 链子币完整配置通过，Solana 携带 `v2Routing` 失败。
- Router 零地址、非 checksum 地址格式校验失败。
- Router 发布前的人工检查清单包含目标网络、地址来源、`WETH()`、`getAmountsOut`、
  `getAmountsIn`、三个 Exact Input `SupportingFeeOnTransferTokens` 方法和三个标准
  Exact Output 方法。
- 母币空数组、超过 8 项、重复、自引用、不存在、跨链引用失败。
- `visible=false` 母币引用通过。
- 多个子币共享同一 Router 或母币通过。
- 母币本身也是子币时只保留直接引用，不递归展开。
- JSON hash、URL、Manifest entry version 与真实响应字节一致。
- dry-run 不写入对象或 Manifest。
- 发布后可以按 Manifest entry 原子回滚到任意已验证历史内容。

## 12. 持续交付要求

- 管理端可以按 EVM 链配置任意 V2 Router 和 1–8 个母币。
- 发布工具完整支持可选 `schemaVersion`、`v2Routing` 和同链跨 token 引用校验。
- Router 不存在品牌白名单，管理员手动确认同一地址具备第 5.1 节全部询价与交易方法。
- 联调环境至少有一个 Pancake V2 样本和一个 Uniswap V2 样本。
- 普通 token JSON 和 Token Ranking 不增加无关字段。
- `v2Routing` 发布、验证和回滚均通过真实 CDN。
- 后端文档、字段帮助、发布日志和操作审计可以追溯 Router 与母币变更。
