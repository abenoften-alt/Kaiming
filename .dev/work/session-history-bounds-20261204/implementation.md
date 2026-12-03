# 实施：会话历史读取与工作集上界

## 服务端

- `src/server/history.ts`
  - `readPiHistory` 现在按 `(path, agentDir, dev, ino, size, mtimeNs)` 缓存完整解析结果；LRU 上限 8 个文件、64MB 估算字节。
  - 解析逻辑抽到 `parsePiHistory`；`readPiHistory` 的 records/header/problems 语义不变。
  - 新增 `readPiHistoryTail(piFile, limit, agentDir)`：从文件末尾按 256KB 分块反向读，最多 8MB；返回尾部消息、`hasEarlier`、最后一个 entry id 和问题。
  - 尾部读只在第一条保留消息有 marker 覆盖时接受；marker 不在窗口、首行不完整、尾部解析出错或超过扫描上限时 fallback 到完整读取。
  - 新增 `clearPiHistoryCache()` 测试钩子。
- `src/server/stream-methods.ts`
  - `session.stream.prepare` 的 idle 文件路径改用 `readPiHistoryTail`；
  - live `currentHistory` 仍先读内存，保持 in-flight 消息可见；
  - `historyLeaf`、`hasEarlier`、`historyProblems` 从 tail 结果取。
- `session.messages.list` 仍使用完整 `readPiHistory`，分页、boundary、correlation 和 problems 契约不变。

## 前端

- `webapp/src/state/slot.ts` 与 `webapp/src/v6/data/slot.ts`
  - `MAX_TRANSCRIPT_MESSAGES = 1000`；
  - snapshot、live `message_start`/`message_end` 都经过 `capItems`，超过上限时丢弃最旧条目，保留最新尾部；
  - `liveKeys` 同步裁剪；
  - `older` 只有剩余空间时加入，部分页面保留最靠近当前视口的部分；满了或空页时把 `hasEarlier` 置 false。
- 两套 `useSession.loadEarlier` 在上限处不再请求服务器，并派发空 `older` 让按钮立即消失。

## 安全/数据边界

- 不删除、截断、压缩或迁移 Pi JSONL。
- 缓存只减少重复解析，不改变文件是事实来源。
- `session.cleanup`/`session.archive` 的持久化语义未改；磁盘保留策略仍是后续独立工作。
