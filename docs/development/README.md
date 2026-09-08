# 开发与维护

这里放与交易引擎生命周期无关的工程约束，迁移 RouteFi 不应删除这些规则。

| 任务 | 文档 |
| --- | --- |
| 首屏/包体积/性能测量 | [performance.md](performance.md) |
| 旧浏览器、布局与交互 | [compatibility.md](compatibility.md) |
| EVM 链参数与能力接入 | [evm-chain-integration.md](evm-chain-integration.md) |
| RPC 录入、测速、故障隔离 | [rpc.md](rpc.md) |

- 当前结构与共享入口见 [architecture](../architecture/frontend-map.md)；保持 W/w 命名和已有存储兼容。
- 静态 JSON 遵循 [backend 契约](../backend/README.md)，大对象存 IndexedDB，清理兼容前核对数据、缓存迁移与回滚依赖。
- BaseDialog 统一管理视口、滚动和焦点；ES2020/BigInt、ES5 启动与可选 API 降级按现有边界维护。
- 命令与质量门禁以 [package.json](../../package.json) 为准。按风险验证，不弱化断言/预算，纯文档不新增业务测试。
- 浏览器回归统一通过 `pnpm run test:e2e` 或 `node scripts/run-e2e.mjs`：直接启动并限时清理自建的 4173 预览与测试进程，默认两个 worker；参数继续传给 Playwright。已有匹配构建可用 `--skip-build`；端口被占用时退出，不复用或关闭现有服务。直接调用 Playwright CLI 时需自行提供预览服务。
- 根路径部署保持 `/` 与服务器路由回退，版本事实源为 public/version.json。`package:zip` 包含版本递增和外部分发，不当作普通本地压缩命令。
- 合并 master、发布与真实资金操作遵守用户明确授权；环境变量规则见 [AGENTS.md](../../AGENTS.md)。
