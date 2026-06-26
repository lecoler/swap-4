# Project Rules

- `W` 是本项目固定的统一品牌名和命名空间。未来网站标题、Logo、对外展示名称可以调整，但代码命名空间、localStorage key、计划文档、测试样例和内部文案默认继续使用 `W` / `w`，不回退到 `momo` / `momoswap`，也不为旧命名保留兼容迁移。
- 项目范围是静态前端加 `contracts/Handler.sol` 合约；不要规划生产后端部署或前端依赖的后端报价/签名服务。
- 普通 Swap 的最优报价交由 RouteFi / Handler 合约能力处理；前端不做多源最优报价竞价。
- 流动性管理只保留 V2 / V3。V4 / Pancake Infinity 流动性管理已废弃，后续不要新增或恢复相关 adapter、配置、UI、测试和 TODO，除非有新的明确计划推翻该决策。
