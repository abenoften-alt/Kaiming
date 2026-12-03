# 会话历史读取与工作集上界

日期：2026-12-04
基线：`db11e6d`
验证档：`broad`（历史读取共享契约 + 聊天状态窗口）
状态：已完成实现、独立 Review PASS、独立 Test PASS；剩余磁盘保留策略不在本 Task。

## 目标

会话历史仍以 append-only JSONL 为事实来源，但读取和显示不再随总历史无界增长：

1. idle 会话的 `session.stream.prepare` 只读尾部，不再全量解析整个 JSONL；
2. 重复的 `session.messages.list` 命中按文件状态失效的缓存；
3. 浏览器聊天状态有明确上界，实时消息保留最新尾部，旧页加载到上限后停止增长；
4. 不删除、不改写 Pi 历史文件，不影响 resume、compaction 和审计。

## 范围

### 服务端

- `src/server/history.ts`
  - 抽出 `parsePiHistory(text, agentDir)`；
  - 新增按 `(path, agentDir, dev, inode, size, mtimeNs)` 失效的有界缓存；
  - 新增 `readPiHistoryTail(piFile, limit, agentDir)`：从文件末尾分块反向读取，返回尾部消息、`hasEarlier`、最后一个 entry id 和尾部问题；找不到 input marker、截断/重写、超过扫描上限时 fallback 全量。
- `src/server/stream-methods.ts`
  - idle 文件路径改用 tail 读取；live `currentHistory` 路径保持不变。
- `src/server/read-methods.ts`
  - 继续使用全量语义的 `readPiHistory`，但走缓存；不改分页、boundary、correlation 的契约。

### 前端

- `webapp/src/state/slot.ts` 和 `webapp/src/v6/data/slot.ts`
  - 增加统一的工作集上限（1000 条）；
  - live 追加超过上限时丢掉最旧条目，保留最新尾部；
  - `older` 在达到上限时不再 prepend；返回给调用方的“还有更早”变为 false。
- `webapp/src/state/useSession.ts` 和 `webapp/src/v6/data/useSession.ts`
  - `loadEarlier` 先检查工作集上限，达到后不请求服务器。
- 两套 shell 保持同一行为，不新增页面。

## 不做

- 不删除、截断、压缩或迁移任何 Pi 历史文件。
- 不改 `session.cleanup` / `session.archive` 的持久化语义；磁盘保留策略是后续独立工作，删除用户历史需要单独确认。
- 不实现完整 sidecar 索引；本轮用尾部读取 + stat 缓存覆盖主要路径。
- 不改分页默认值（50/200）和快照条数（100）。
- 不做虚拟列表；先保证状态有界，DOM 随状态有界。

## 验收

1. 同一个未变化的 9.8MB JSONL 连续读取：第一次解析，第二次命中缓存，返回 records/header/problems 完全一致。
2. 文件追加、截断、替换或 `agentDir` 变化后缓存失效；不会返回旧尾部。
3. idle 长会话 `stream.prepare` 的尾部 100 条、inputId 关联、`hasEarlier`、`historyLeaf` 与全量读取一致；marker 超出扫描上限时 fallback，不产生 null inputId。
4. live 会话仍使用内存 `currentHistory`，不能因为 tail 路径丢 in-flight 消息。
5. 浏览器 `slot.items` 不超过 1000；live 消息仍保留最新；达到上限后 `loadEarlier` 不再发请求。
6. 现有分页、快照、重连和 Task 读取行为不变；完整 `session.messages.list` 仍报告全文件 problems；idle 尾部读取只报告尾部 problems，尾部解析出错时回退完整读取。

## 验证

- 服务端定向：history tail/cache、server-stream、server-read。
- 前端定向：slot reducer、session channel。
- 负向控制：
  - 追加后缓存必须失效；
  - marker 在扫描窗口外必须 fallback，而不是返回 `inputId:null`；
  - 修复前的工作集无界行为必须有失败用例。
- 全量：`npm test`（broad，理由：共享历史读取 + 两套聊天状态）。
- 类型检查：`webapp` 与 `kaiming`，记录既有诊断。

## 风险与回退

- 尾读如果语义不能完全复刻全量，宁可 fallback；不能为了快静默改变 `inputId`/leaf。
- 缓存上限按文件大小和条目数双重限制，避免把多个 10MB 历史常驻内存。
- 1000 条是产品显示上界，不是历史删除；用户重新打开会话仍从最新尾部开始。
- 涉及删除的磁盘保留策略不在本轮，后续需要用户明确选择 TTL/归档/整会话清理。
