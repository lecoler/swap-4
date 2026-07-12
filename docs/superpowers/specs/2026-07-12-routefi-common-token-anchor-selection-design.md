# RouteFi Common Token Anchor Selection Design

## 状态

已由用户于 2026-07-12 选择方案 1：单一常用币源加 Swap 专用配对策略。

## 目标

- BSC 用户主动选择 Swap 币对后，至少一侧属于当前常用代币集合。
- 当前常用代币为 `BNB / WBNB / USDT / USDC / USD1 / FIST`，RouteFi 合约已全面支持该集合。
- 后续增删常用代币时，只修改 `common-tokens.ts`，RouteFi base 判断、feeMode、选币约束和文档验收自动同步。
- 消除 `SwapPage` 渲染阶段抛出 `TOKEN_TO_TOKEN_NOT_ALLOWED` 的未捕获异常。
- 清除旧四币硬编码、普通/内盘两套用户选币分支和重复 RouteFi token 配置。

## 已确认规则

1. 常用币角色是动态的，不固定为支付侧或接收侧。
2. 用户新选择导致两侧都非常用时，保留刚选择的代币，把另一侧改为默认主币 BNB。
3. 常用币之间允许交易。
4. 点击上下币切换只交换方向，不重选代币。
5. 历史缓存若出现两个非常用代币，重置为默认 `BNB -> USDT`。
6. Handler 识别出 FourMeme、Flap 或 OpenFour 后，内盘可继续按合约返回的实际募集币校正另一侧；RouteFi 锚点规则不能覆盖这一步。
7. Liquidity 继续允许任意合法 V2/V3 币对，不继承 Swap 的 RouteFi 锚点限制。

## 架构

### 单一来源

`src/ecosystems/evm/domains/tokens/common-tokens.ts` 是 common/base token 的唯一地址来源。RouteFi `isBaseToken()` 按 chainId 和地址查询该集合；RouteFi config 不再维护 `tokens` 和 `baseTokenSymbols` 副本。BNB 仍以 `ZERO_ADDRESS` 进入 quote/swap，不再为了 base 判断额外映射成 WBNB。

### Swap 专用配对策略

新增纯函数策略层，先复用 `applyTokenPairSelection()` 的去重/反选规则，再执行 RouteFi common anchor 约束。策略结果显式返回是否自动替换了另一侧，页面据此决定是否清空双边金额。通用 `applyTokenPairSelection()` 保持不变，继续供 Liquidity 使用。

### 数据流

```text
用户选择/导入代币
  -> 通用去重与反选
  -> 当前链启用 RouteFi？
      -> 否：保留通用结果
      -> 是：至少一侧 common？
          -> 是：保留结果
          -> 否：保留新选代币，另一侧设为默认主币 BNB
  -> 清理旧 quote/finalQuote/readiness
  -> Handler selection orchestrator 识别模式
      -> RouteFi：按当前配对询价
      -> 内盘：允许合约实际 raised token 校正
```

### feeMode 与错误

- common -> 任意：`FROM_INPUT / 0`
- 任意 -> common：`FROM_OUTPUT / 1`
- common -> common：`FROM_INPUT / 0`
- 非 common -> 非 common：仅作为外部/异常状态的防御性拒绝

严格合约构造器可以继续抛出业务错误；组件 render/useMemo 只能消费非抛错的 pair policy。非法状态应停止询价、清理旧 quote 并展示通用“至少一侧为常用代币”提示，不能出现未捕获 Promise/render 异常。

## 状态与缓存

- 普通单侧替换沿用现有依赖金额清理规则。
- 自动替换另一侧、重复币反选导致两侧变化、历史非法缓存回退时，双边金额和全部 quote/readiness 状态必须清理。
- 当前存储 key 不迁移、不保留非法旧值兼容；读取时校验后直接回退默认币对。
- token list 异步刷新只更新同地址 metadata，不得绕过 pair policy 恢复非法组合。

## 文档策略

活跃文档统一写当前六币集合和单一来源规则。历史已完成计划保留当时记录，但在顶部标记四币结论已废弃，禁止后续照旧实现。用户提示改为不枚举符号的稳定文案，避免每次 common token 更新都修改 i18n。

## 测试与验收

- 纯函数覆盖两侧选择、常用/非常用组合、重复选择、导入代币和自动 BNB。
- 持久化覆盖合法恢复、缺失 token、损坏缓存、双非常用缓存回退。
- feeMode 覆盖六个常用代币的输入/输出方向，并证明新增 common token 无需改 fee-mode 文件。
- SwapPage 覆盖无 render 异常、旧 quote 清理、内盘 raised token 校正和 Liquidity 不受影响。
- `pnpm run check` 全通过；Control Chrome 在已连接 BSC 页面完成 no-tx 选币验收，不签名、不广播。

## 非目标

- 不修改 RouteFi 合约、Handler.sol、提交 calldata、gas、EIP-5792、流动性页面或 Solana Swap。
- 不限制 TokenSelector 的搜索/导入列表；约束发生在用户确认选择后。
