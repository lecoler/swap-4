# 当前待办事务

更新时间：2026-08-13

本文件只记录已有明确触发条件、当前尚不能执行的后续清理事项。事项完成后应删除对应
条目，并把仍然有效的长期规则归入正式文档。

## STATIC-I18N-V1-COMPAT

状态：前端 v1/v2 接入与本地 Fixture 验收已完成；等待该前端版本发布并经过稳定版本观察。

提醒条件：支持 v1/v2 的前端版本发布后保留旧格式兼容；在第 1 个后续稳定版本开始
核对，最迟在第 2 个后续稳定版本再次评估是否可以清理。

待处理内容：

- 移除 Token Ranking v1 `description` 类型和解析分支。
- 移除 Announcements v1 `content` 类型和解析分支。
- 移除只服务于 v1 的 fixtures、兼容测试和转换代码。
- 按届时缓存策略清理或迁移只包含 v1 payload 的 last-known-good。

执行前必须同时确认：

- 生产环境所有 Token Ranking 与 Announcements payload 已更新为 `schemaVersion: 2`。
- 仍需支持的回滚数据均为 v2，不再依赖 v1 静态 JSON。
- v2 已经过 1–2 个后续稳定前端版本验证。
- 旧缓存已有明确的过期、迁移或废弃处理方式。
- 删除兼容分支后的 lint、i18n 检查、单元测试和生产构建全部通过。

未满足以上条件时继续保留 v1 兼容，不提前清理。

## STATIC-DATA-IDB-V1-LOCALSTORAGE-MIGRATION

状态：Token List、Token Ranking 与 Announcements 已切换到 IndexedDB
`w.staticDataCache.v1/resources`；旧 localStorage 只读迁移兼容已接入。

提醒条件：包含本次 IndexedDB 迁移的前端版本上线后，完整保留 3 个后续稳定前端版本；
第 2 个后续稳定版本开始核对迁移情况，第 3 个后续稳定版本发布并稳定后执行移除评估。

当前首屏白名单仍保留这三类只读迁移 key；只有发生 localStorage 配额恢复时，才会把它们
作为第一优先级的可重新下载数据回收。该恢复行为不提前改变下述 3 个稳定版本移除门槛。

待处理内容：

- 移除 `readStaticDataCacheWithLegacy()` 及其 localStorage JSON 读取分支。
- 删除 `w.staticData.tokenList.v2:*`、`w.staticData.tokenRanking.v2:*`、
  `w.staticData.announcements.v1` 的兼容 key 常量和迁移测试。
- 把以上 key 调整为纯废弃缓存清理项，保留 IndexedDB 不可用时的会话内存与网络降级。
- 更新 `project-rules.md`、`frontend-reuse-guide.md` 与本待办；完成后删除本节。

执行前必须同时确认：

- 迁移版本已经历 3 个后续稳定前端版本，期间没有 IndexedDB blocked、旧 WebView
  不可用或离线缓存恢复方面的集中反馈。
- 主流线上用户已经至少成功运行一次迁移版本；仍需支持的回滚版本不依赖重新写入这些
  localStorage key。
- 删除旧 key 后，Token List、榜单和公告的冷缓存、热缓存、离线 stale、跨链隔离及
  IndexedDB 不可用降级测试全部通过。
- lint、i18n、完整单元测试、生产构建和当前 Chrome 页面回归全部通过。

未满足以上条件时继续保留只读迁移，不把大对象重新写回 localStorage。
