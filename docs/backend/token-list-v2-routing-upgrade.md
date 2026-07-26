# 后端 Token List v2 子母代币路由升级说明

更新时间：2026-07-26

状态：待后端实施。本文件是 BSC 子母代币 V2 路由字段的后端交付契约；
通用静态数据发布、Manifest、内容寻址、缓存头和回滚规则继续遵守
[`static-json-data-backend-integration.md`](static-json-data-backend-integration.md)。

前端总计划：
[`../plans/bsc-v2-child-token-routing-plan.md`](../plans/bsc-v2-child-token-routing-plan.md)。

## 1. 升级目标

后端管理端需要允许运营人员为 BSC Token List 中的某个代币配置：

- 一个任意 V2-compatible Router 合约地址；
- 一个或多个母币地址。

发布后的前端仅在当前交易对任意一端命中该配置时，加载 BSC V2 子币独立报价来源。
Router 和母币列表完全由后端 JSON 提供，前端不维护 Router 白名单。

## 2. 版本策略

- BSC Token List 增加路由字段后，payload `schemaVersion` 从 `1` 升级为 `2`。
- Manifest 自身无需因本字段单独升级；仍按当前 Manifest schema 和 entry 规则发布。
- Token List entry `version/hash/url` 和 Manifest `revision/updatedAt` 必须随内容变化更新。
- 新前端同时兼容 Token List schema v1 与 v2。
- schema v1 token 继续只允许原字段，不得夹带 `v2Routing`。
- schema v2 普通 token 可以省略 `v2Routing`。
- Solana 和非 BSC Token List 第一版继续使用现有 schema；不得发布 `v2Routing`。
- 上线顺序必须是“前端先支持 v2，后端再发布 v2”，避免旧前端因严格 schema 拒绝新数据。

## 3. JSON 结构

### 3.1 可直接理解的模板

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
          "<EIP-55 母币一合约地址>",
          "<EIP-55 母币二合约地址>"
        ]
      }
    },
    {
      "address": "<与上方母币一完全一致的EIP-55地址>",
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

### 3.2 新增字段

| 字段 | 类型 | 必填 | 规则 |
| --- | --- | --- | --- |
| `token.v2Routing` | object | 否 | 仅 BSC schema v2 允许；存在即启用子币 V2 路由 |
| `v2Routing.routerAddress` | string | 是 | 非零、完整 42 字符 EIP-55 地址；BSC 上必须有 runtime code |
| `v2Routing.additionalBaseAddresses` | string[] | 是 | 1–8 项；完整 EIP-55 地址；大小写不敏感去重 |

`v2Routing` 只允许 `routerAddress` 和 `additionalBaseAddresses` 两个 key。
第一版不发布以下字段：

- Router label、图标或排序；
- Factory、Pair、fee、slippage；
- RouteFi Adapter、venue 或 routeHash；
- 实时价格、流动性、税率或风险；
- exact input/output 开关；
- 前端 chunk、缓存或功能开关。

这些运行时数据不得固化到 Token List。RouteFi Adapter 可执行性由前端和已部署合约
在运行时能力门禁中验证，不能仅凭后端配置宣称可交易。

## 4. 地址和引用校验

### 4.1 Router

发布工具必须校验：

1. 地址是完整 EIP-55 checksum，非零。
2. 目标网络固定为 BSC Mainnet，Chain ID `56`。
3. `eth_getCode(router, latest)` 返回非空。
4. 只读调用符合 V2 Router 的 `getAmountsOut(uint256,address[])` 和
   `getAmountsIn(uint256,address[])` 返回结构。
5. `factory()` 可读取且返回非零、有 code 的 Factory。
6. wrapped native getter 至少有一个符合该 Router 实现；校验结果写入后端发布日志，
   但不增加 JSON 字段。

Router 不做品牌白名单。只要通过地址、bytecode 和 V2 只读 ABI 校验即可发布；
运行时单条路径回滚由 Handler 隔离，全部失败时前端显示暂无流动性。

### 4.2 母币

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

### 4.3 发布一致性

- 后端必须先解析完整 token 数组，再执行跨 token 引用校验。
- 任意一条子币配置错误时，整份候选 Token List v2 发布失败。
- 不允许静默删除错误母币或只发布部分配置。
- 地址比较大小写不敏感，最终输出使用后端验证后的 EIP-55 形式。
- 同一个子币只能出现一次，继续沿用现有 token 地址去重规则。

## 5. Router 参考值

以下仅是后台录入和联调参考，不是 Handler 白名单。

### 5.1 PancakeSwap V2 Router（BSC Mainnet）

```text
0x10ED43C718714eb63d5aA57B78B54704E256024E
```

- 官方来源：[PancakeSwap v2 Addresses](https://developer.pancakeswap.finance/contracts/v2/addresses)
- BscScan：
  [PancakeSwap V2 Router](https://bscscan.com/address/0x10ED43C718714eb63d5aA57B78B54704E256024E#code)
- 2026-07-26 本地复核：`viem.getAddress()` 原样通过；BSC PublicNode
  `eth_getCode` 返回非空 runtime，长度 `21,936` bytes。

### 5.2 Uniswap V2 Router02（BNB Chain）

```text
0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24
```

- 官方来源：[Uniswap V2 Deployments](https://developers.uniswap.org/docs/protocols/v2/deployments)
- BscScan：
  [Uniswap V2 Router02](https://bscscan.com/address/0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24#code)
- 2026-07-26 本地复核：`viem.getAddress()` 原样通过；BSC PublicNode
  `eth_getCode` 返回非空 runtime，长度 `17,891` bytes。

后端不得因为地址与上述参考值不同就拒绝发布；新增任意 Router 时按第 4.1 节重新完成
链、checksum、runtime 和 V2 ABI 校验。

## 6. 后台管理项

建议在 BSC 代币编辑页增加：

| 管理项 | 控件 | 校验 |
| --- | --- | --- |
| 启用 V2 子币路由 | switch | 关闭时清空草稿或不发布 `v2Routing` |
| V2 Router 地址 | address input | EIP-55、BSC code、V2 ABI |
| 母币列表 | 多选 + 地址搜索 | 只能选择当前 BSC Token List 中的 token，1–8 项 |
| 母币可见性 | 复用 token visible | `false` 仍允许作为路由母币 |
| 只读验证 | action | 展示 Router code、Factory、wrapped native 和一次探测结果 |

管理端保存草稿时可以暂时不完整，但执行 publish/dry-run 时必须满足完整 schema。
管理端应展示“Router 可由调用方任意配置，但最终 RouteFi 是否可执行仍由前端和合约门禁确认”，
避免把 Router 只读成功等同于生产可交易。

## 7. 前端解析约定

后端需要了解以下前端行为，以便联调：

- Token List v1：没有子币配置，全部走现有来源。
- Token List v2：只有 `v2Routing` 完整有效的 token 被标记为子币。
- 任意交易端命中子币时才动态加载新增报价 chunk。
- 如果币对两侧均不是 RouteFi 常用代币，前端保留用户刚选择的 token，
  并把另一端自动替换为 BNB。
- 候选路径由 BSC 常用代币、当前子币母币和交易端点组成，最多 3 个池跳。
- Router 请求失败不会使 Token List 失效；只影响该次报价并触发普通 RouteFi 回退。
- Token List revision、Router 或母币变化会使旧子币 Route 和报价缓存失效。
- `visible=false` 母币不出现在选币弹层，但前端仍保留其路由 metadata。

## 8. 发布流程

1. 确认目标环境前端已经支持 Token List schema v2。
2. 在后台为试点子币录入 Router 和母币。
3. 执行 token list v2 schema、地址、Router ABI 和跨 token 引用校验。
4. 执行 `publish token-list:56 --environment <env> --dry-run`。
5. 生成新的 payload version、UTF-8 JSON 字节和 SHA-256。
6. 上传内容寻址 JSON，不覆盖旧对象。
7. 从真实 CDN 重新下载并校验 hash、Content-Type 和 Cache-Control。
8. 使用当前 Manifest ETag 合并更新 BSC `tokenLists["56"]` entry。
9. 从真实入口读取 Manifest 和 Token List v2，确认新字段未被 CDN/序列化层删除。
10. 联调普通 token、子币买入、子币卖出、无流动性 Router 和隐藏母币。
11. 第一批只发布少量试点子币；观察后再扩大配置。

## 9. 回滚

后端回滚不删除新内容对象：

1. 读取当前 Manifest 和 ETag。
2. 把 BSC token list entry 指向上一份已验证的 schema v1 或 v2 内容。
3. 生成新的 Manifest revision/updatedAt。
4. 使用 `If-Match` 条件写入。
5. 从真实入口确认前端恢复普通 RouteFi 行为。

前端双版本兼容，因此回滚到 schema v1 不需要同步回滚前端。

## 10. 后端测试清单

- schema v1 原样通过。
- schema v1 携带 `v2Routing` 必须失败。
- schema v2 普通 token 省略 `v2Routing` 通过。
- schema v2 子币完整配置通过。
- Router 零地址、非 checksum、EOA、无 code、ABI 不兼容失败。
- 母币空数组、超过 8 项、重复、自引用、不存在、跨链引用失败。
- `visible=false` 母币引用通过。
- 多个子币共享同一 Router 或母币通过。
- 母币本身也是子币时只保留直接引用，不递归展开。
- JSON hash、URL、Manifest entry version 与真实响应字节一致。
- dry-run 不写入对象或 Manifest。
- v2 发布后可以按 Manifest entry 原子回滚到 v1。

## 11. 后端交付完成定义

- 管理端可以配置任意 BSC V2 Router 和 1–8 个母币。
- 发布工具完整支持 Token List schema v2 和跨 token 引用校验。
- Router 只做通用链上/ABI 校验，不存在品牌白名单。
- 前端联调环境至少有一个 Pancake V2 样本、一个 Uniswap V2 样本和一个无流动性样本。
- 普通 token JSON 和 Token Ranking 不增加无关字段。
- v1/v2 发布、验证和回滚均通过真实 CDN。
- 后端文档、字段帮助、发布日志和操作审计可以追溯 Router 与母币变更。
