# Chain-specific Handler workspace

`ca/` 用于按链隔离 Handler 合约源码、只读验证与部署后运维工具。

- `ca/bsc/`：BSC 单一 Remix Workspace；现有 `Handler` 源码与独立
  `V2RoutingHandler` 同级管理，两个合约分别部署和验收；V2 合约已部署并启用。
- `ca/base/`：已部署的 Base Handler 源码、部署前后验证、外部部署记录和提款工具。
- `ca/ethereum/`：Ethereum Mainnet Handler 部署候选、部署前只读验证、空部署记录和提款工具；当前等待用户部署。
- `ca/pgp/`：PGP BTCD stable-anchor Handler、部署前后 state override/安全验证、独立部署记录和提款工具；Handler 已部署、精确充值 `10 PGA` 并通过真实余额三阶段测税，生产前端 Profile 已启用。
- Base Handler 的外部部署记录与前端 Handler 配置必须保持两个独立、版本化的事实源，不得运行时互相读取。

Base internal-anchor Handler 已部署到 `0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155`，Ethereum internal-anchor Handler 已部署到 `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042`；两者均充值固定 `0.0001 ETH` 测税样本并接入前端。各链 `deployments/*.json` 独立记录已验收的部署与充值交易，`.env` 只允许保存 RPC 与私钥；提款脚本可能广播真实交易，必须按链级 README 的确认参数人工执行。
