# EVM 链接入与维护

核对日期：2026-09-06。仅在用户明确要求新增或修改链时使用；不包含历史验收表或待开发计划。

## 当前架构

一套 EVM 页面和状态机，通过轻量 descriptor、按链动态注册、Feature Profile 与 capability 组合能力。
App 的可选网络不等于已经完成生产发布。BSC 当前使用 Unified，不按新增普通 RouteFi 链的默认路径重新接入。

## 代码事实源

| 能力 | 入口 |
| --- | --- |
| 轻量链描述 / 可选网络 | [evm-chains.ts](../src/config/evm-chains.ts)、[networks.ts](../src/config/networks.ts) |
| 注册类型与动态 Registry | [EVM config](../src/ecosystems/evm/config/) 中 chain-registration、chain-registry、chain-feature-profiles |
| 每链配置 | [profiles](../src/ecosystems/evm/config/profiles/)、[registrations](../src/ecosystems/evm/config/registrations/) |
| 能力组合 | [orchestration/chain-capabilities](../src/ecosystems/evm/features/swap/orchestration/chain-capabilities/) |
| Quote / Handler / 钱包 | [domains](../src/ecosystems/evm/domains/)，复用现有能力 |
| 合约、部署与验证 | [ca](../ca/) 对应链目录；链间共享脚本在 ca/shared |
| 回归与候选事实 | [tests/unit](../tests/unit/)、[scripts](../scripts/)、[e2e](../e2e/) |

## 接入步骤

1. 先核对链 ID、原生资产/decimals、explorer、公开 RPC、Multicall、wrapped token、协议与交易类型。不能从相似链复制地址。
2. 对照现有最接近的链 Profile，确认需要 RouteFi、Handler、Liquidity、特殊钱包/Gas 或候选 API 的哪些能力。不能因文档提到某协议就把它加入范围。
3. 新增最小 descriptor，并通过注册器按需加载 Profile。App 不静态导入地址、RPC、完整 ABI 或所有链配置。
4. 普通链默认复用 RouteFi 固定路线和当前 Handler 架构；任何链级例外必须有明确需求和能力配置，不把例外复制到所有链。
5. 接入代币、Gas、Liquidity、图片与钱包网络参数，沿现有注册/asset manifest/存储隔离，不复制页面和缓存。
6. 新合约或部署切换时核对 ABI、runtime/权限/依赖，原子更新地址、schema、revision 与缓存身份。部署和资金操作须单独符合用户授权。
7. 按实际能力运行候选/只读、单元和必要浏览器回归；在确认真实发布前，只记录“仓库实现/验证”，不宣称生产启用。

## 不可省略的边界

- 所有配置、缓存、余额、授权、pending 与历史按 chain ID 隔离；地址相同不代表同一网络部署。
- PGP 维持 legacy Type-0；新链支持 EIP-1559 与否需要实际证据，不默认继承。
- QuoteEngine/Executor/Handler 的职责保持分开；Handler 展示价格不用于结算，测税 evidence 只按已有可信条件消费。
- Liquidity 只开放 Profile 中明确支持的 V2/V3 adapter；Swap V4 不自动带来 V4 Liquidity。
- RPC 能力在配置录入时验证，运行期测速不反复做开发期能力探测；节点配置和内部开发节点遵循 [RPC 管理](rpc-node-management.md)。
- 缺失某能力时复用 capability 的明确不可用状态，不伪造报价、价格或税率。
- 新链必须维持 [首屏边界](ecosystem-runtime-boundary.md)、[性能预算](performance-budget.md) 与 [旧设备支持](legacy-device-compatibility.md)。

接入后的稳定事实写入链 Profile、部署记录和项目状态；小步骤、临时样例、验收流水与旧代码片段保留在 Git，不建立长期完成清单。
