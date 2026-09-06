# EVM 链接入与维护

核对日期：2026-09-06。仅在用户明确要求新增或修改链时使用；不包含历史验收表或待开发计划。

## 当前架构

一套 EVM 页面和状态机，通过轻量 descriptor、按链动态注册、Feature Profile 与 capability 组合能力。
App 的可选网络不等于已经完成生产发布。当前引擎分布见 [交易体系索引](../trading/README.md)；新增链先确认采用的体系，不默认接入旧 RouteFi。

## 代码事实源

| 能力 | 入口 |
| --- | --- |
| 轻量链描述 / 可选网络 | [evm-chains.ts](../../src/config/evm-chains.ts)、[networks.ts](../../src/config/networks.ts) |
| 注册类型与动态 Registry | [EVM config](../../src/ecosystems/evm/config/) 中 chain-registration、chain-registry、chain-feature-profiles |
| 每链配置 | [profiles](../../src/ecosystems/evm/config/profiles/)、[registrations](../../src/ecosystems/evm/config/registrations/) |
| 能力组合 | [orchestration/chain-capabilities](../../src/ecosystems/evm/features/swap/orchestration/chain-capabilities/) |
| Quote / Handler / 钱包 | [domains](../../src/ecosystems/evm/domains/)，复用现有能力 |
| 合约、部署与验证 | [ca](../../ca/) 对应链目录；链间共享脚本在 ca/shared |
| 回归与候选事实 | [tests/unit](../../tests/unit/)、[scripts](../../scripts/)、[e2e](../../e2e/) |

## 接入步骤

1. 先核对链 ID、原生资产/decimals、explorer、公开 RPC、Multicall、wrapped token、协议与交易类型。不能从相似链复制地址。
2. 按用户需求确定 Unified、RouteFi 或其他明确支持的交易体系，再对照同体系的链 Profile，确认报价、执行、展示/模拟、Liquidity、特殊钱包/Gas 或候选 API 的能力范围。不能因文档提到某协议就把它加入范围。
3. 新增最小 descriptor，并通过注册器按需加载 Profile。App 不静态导入地址、RPC、完整 ABI 或所有链配置。
4. 接入所选体系的引擎映射、报价源和提交路径：Unified 遵循其链 Profile 与版本 adapter；RouteFi 遵循其固定 Route 与 Handler 约束。链级例外由明确需求和能力配置表达，不复制到所有链。
5. 接入代币、Gas、Liquidity、图片与钱包网络参数，沿现有注册/asset manifest/存储隔离，不复制页面和缓存。
6. 新合约或部署切换时核对 ABI、runtime/权限/依赖，原子更新地址、schema、revision 与缓存身份。部署和资金操作须单独符合用户授权。
7. 按实际能力运行候选/只读、单元和必要浏览器回归；在确认真实发布前，只记录“仓库实现/验证”，不宣称生产启用。

## 不可省略的边界

- 所有配置、缓存、余额、授权、pending 与历史按 chain ID 隔离；地址相同不代表同一网络部署。
- PGP 维持 legacy Type-0；新链支持 EIP-1559 与否需要实际证据，不默认继承。
- 报价、执行、展示价格与账户模拟保持职责分离；展示估值不能替代结算保护。Handler、PriceLens、税率 evidence 的具体约束分别查所选 [交易体系](../trading/README.md)，不混用两套实现。
- Liquidity 只开放 Profile 中明确支持的 V2/V3 adapter；Swap V4 不自动带来 V4 Liquidity。
- RPC 能力在配置录入时验证，运行期测速不反复做开发期能力探测；节点配置和内部开发节点遵循 [RPC 管理](rpc.md)。
- 缺失某能力时复用 capability 的明确不可用状态，不伪造报价、价格或税率。
- 新链必须维持 [首屏边界](../architecture/runtime-boundary.md)、[性能预算](performance.md) 与 [旧设备支持](compatibility.md)。

接入后的稳定事实写入链 Profile、部署记录和项目状态；小步骤、临时样例、验收流水与旧代码片段保留在 Git，不建立长期完成清单。
