# W V3 Liquidity Market Price And Auto Amounts Plan

## 目标

让 V3 添加流动性更接近官方体验：

- 未创建池子时，支持一键“使用市价”填入初始化价格。
- 已有池子时，支持输入总预算金额后，按当前价格和持仓区间自动拆分两个代币数量。
- 保留手动输入两个代币数量的能力，避免高级用户无法精确控制。

## 背景判断

V3 的“初始化价格”和“输入金额”不是同一个概念：

- 初始化价格：只在池子未创建时使用，用来设置新池子的初始兑换价格。
- 输入金额：用户准备投入的资金规模，已有池子和未创建池子都可以填写。
- 自动拆分数量：根据当前价、最低价、最高价和用户预算，计算应投入多少 token0 / token1。

当前 `docs/plans/archive/completed/2026-06-10-w-v3-liquidity-price-range-ui.md` 已完成轻量价格区间编辑器。本计划在该基础上补齐“市价初始化”和“预算自动拆分”。

## 设计

### 1. 使用市价

- 仅在 V3/V4 CL 池子需要初始化且能拿到可靠价格时显示可点击状态。
- 市价来源优先使用现有 `useTokenPricePolling` 的 USD 价格：
  - 若 token0 和 token1 都有 USD 价格，则 `token1 per token0 = token0Usd / token1Usd`。
  - 若任一价格缺失，则按钮禁用，用户仍可手动输入初始化价格。
- 点击后写入 `initialPriceInput`，不自动提交交易。

### 2. 总金额自动拆分

- 仅 V3 添加流动性第一阶段启用。
- 用户输入总预算金额后，按当前价格、tickLower、tickUpper 计算 token0 / token1 的理论配比。
- 预算单位使用 USD，因为当前项目已有 token USD 价格轮询和 `calculateUsdValuation`。
- 若当前价格低于区间，只分配 token0；高于区间，只分配 token1；区间内两边按同一单位 liquidity 所需金额比例分配。
- 自动写入现有 `amountA` / `amountB`，提交交易仍复用现有 adapter 和 approval 流程。

### 3. 三方联动

- 用户编辑总预算金额时，自动重算 token0 / token1 数量。
- 用户编辑任一 token 数量时，自动重算另一个 token 数量和总预算金额。
- 快捷余额按钮仍保留原行为，并复用同一套三方联动计算。

### 4. 数学工具

- 在 `src/liquidity/math/ticks.ts` 补充可复用方法：
  - 计算指定 tick 区间下，一单位 liquidity 需要的 token0 / token1。
  - 根据总 USD 预算、token0 数量或 token1 数量缩放得到另外两项。
- 继续保留中文注释，说明 V3 区间内、区间外的单币/双币分配规则。

## 验收

- 未创建 V3 池子时，“使用市价”能把初始化价格填入输入框。
- 价格缺失时，“使用市价”不可点击，用户可手动输入。
- V3 已有池子时，输入总预算后两个 token 数量自动填充。
- 修改价格区间后，再次输入总预算会按新区间重新拆分。
- 直接编辑 token 数量不会被总预算逻辑反复覆盖。
- 单元测试覆盖区间内、低于区间、高于区间三种自动分配。

## 执行结果

状态：已执行。

- 已在 V3 未初始化池子的 `初始价格` 子标题行放置“使用市价”按钮，并将初始价格输入并入同一区域；汇率分母图标为无边框图标按钮，V4 CL 仍保留独立起始价格输入。
- 已按 token0/token1 的 USD 价格计算 `1 token0 = ? token1`，并填入初始化价格。
- 已在 V3 添加流动性右侧金额区增加 `输入金额` 子标题；价格可靠时展示“总投入金额”输入框，价格不可靠时隐藏该模块。
- 已新增 `calculateV3AutoAmounts`，支持按当前 tick、区间 tick 和 USD 预算/token0 数量/token1 数量三方联动；其中总预算模式需要双币 USD 价格，单边代币数量模式可在无 USD 价格的新池中计算另一边。
- 已保留 `calculateV3AutoAmountsFromUsdBudget` 作为预算输入的兼容包装。
- 已处理原生币价格别名：原生币会用 wrapped native 地址读取 USD 价格，并回填到原生币地址展示和计算。
- 已保留手动双币输入；用户编辑任一 token 数量时，会按同一份 V3 liquidity 重新计算另一个 token 和总金额。
- 已补充单元测试覆盖数学、组件和页面接线。

## 文档同步

- `docs/frontend-reuse-guide.md` 已记录新增复用方法和 `AddLiquidityPanel` 能力。
- `docs/project-status.md` 已记录 V3 市价初始化与总金额自动拆分。
- `docs/plans/README.md` 已登记本计划。
- `docs/todo.md` 已检查，本次没有新增暂缓项。
