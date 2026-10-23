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
- Node.js 开发版本记录在 [`.nvmrc`](../../.nvmrc)，当前为 24.22.1；pnpm 保持 11.9.0。当前 Windows 机器的 NVM 1.2.2 位于含空格的 `D:\Program Files\nvm`，其 `nvm use` 存在路径引用错误；活动入口 `D:\Program Files\nodejs` 使用目录联接指向 `v24.22.1`，旧版本目录保留。后续切换须核对实际入口、`node --version` 与 `pnpm --version`；已运行的开发进程须重启才使用新 Node，不能把安装成功等同于进程已升级。
- 浏览器回归统一通过 `pnpm run test:e2e` 或 `node scripts/run-e2e.mjs`：直接启动并限时清理自建的 4173 预览与测试进程，默认两个 worker；参数继续传给 Playwright。已有匹配构建可用 `--skip-build`；端口被占用时退出，不复用或关闭现有服务。直接调用 Playwright CLI 时需自行提供预览服务。
- EVM 浏览器测试桩统一使用 `e2e/mocks/aggregator.ts`：模拟当前 `/v3/quote` 流及辅助合约，交易断言解码当前 SwapExecutor。内盘用参数化场景覆盖固定首末腿、独立详情加载和授权对象；旧 RouteFi/Unified 报价桩已退出。`ethereum-cold-quote.spec.ts` 是显式启用的在线只读测试，默认跳过，不把离线浏览器回归作为真实链上成交验证。
- 用户提供的热门币头像用 `scripts/import-token-icons.mjs <chainId> <manifest.json> [node-module-directory]` 导入；清单包含 `symbol/address/url`，使用本地 sharp，输出到 `public/assets/tokens/<chainId>/`，复用重复图片，最长边 112px、单张 12KiB，随后更新链 Token Profile 并执行静态图片门禁。
- 池子/发行平台图标复用同一脚本的 `--pools <manifest.json> [node-module-directory]`，清单使用 `symbol/url`，输出到 `public/assets/pools/`；最长边 64px、单张 8KiB，接入既有 `pool-asset-manifest.ts`，不在公共 UI 加平台分支。
- 已经通过浏览器下载的图片可在清单项增加 `file` 本地路径，保留 `url` 记录原始来源，复用同一压缩与去重流程。
- 图标导入比较无损 WebP 与 quality 80 的结果，保留较小文件，透明通道使用 quality 100。既有无损头像/池图标可用 `scripts/import-token-icons.mjs --optimize [node-module-directory]` 预览，确认后加 `--write`；保留尺寸与路径，不再次压缩已有有损图。更新后检查实际展示尺寸和透明边缘。
- 根路径部署保持 `/` 与服务器路由回退，版本事实源为 public/version.json。`package:zip` 包含版本递增和外部分发，不当作普通本地压缩命令。
- 合并 master、发布与真实资金操作遵守用户明确授权；环境变量规则见 [AGENTS.md](../../AGENTS.md)。
