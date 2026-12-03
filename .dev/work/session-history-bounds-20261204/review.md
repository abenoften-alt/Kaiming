# 独立 Review：会话历史读取与工作集上界

Review 由独立只读 Session 执行；未修改仓库，临时探测脚本在 `/tmp` 并清理。

## 结论

**PASS**。无 P0/P1/P2 阻塞项。

## 已关闭发现

- **F1 恰好 `limit` 条消息的 `hasEarlier`**：尾部接受条件从切片后的 `tail.messages.length` 改为解析段 `messageCount > limit`；新增 30×10KB filler + marker + 100×1KB 消息的真实负向控制。Review 用旧条件副本复现 `hasEarlier=true`，修复后为 `false`，测试会正确失败/通过。
- **F2 短读空洞**：`readRange()` 循环填满每块，短读返回 `null` 并回退完整读取；不再先移动 offset 后丢弃末尾字节。
- **F4 v6 `liveKeys` 与 `hasEarlier`**：v6 `message_start` 使用 `capLiveKeys` 并同步 `hasEarlier`，与 state 版本一致；`v6-slot-bound` 1001 帧负向测试验证旧实现会留下超限 key。

## 接受的范围边界

- **F3 `historyProblems`**：完整 `session.messages.list` 仍报告全文件 problems；idle 尾部读取只报告尾部 problems，尾部解析出错时回退完整读取。该边界已写入 Plan、`runtime-contract.md` 和 `validation.md`，不属于未记录回归。

## 证据

- 75 个 >256KB 随机历史（marker/无 marker/compaction/空行，limit 1–120）与全量读取在 messages、inputId、content、leaf、hasEarlier 上 0 处不一致。
- 9.1MB 文件 marker 超出 8MB 扫描窗时回退完整读取，inputId 无 null。
- 截断缓存失效、追加缓存失效、agentDir 隔离均有测试。
- 替换仍由 `dev+ino` 身份保证，无专门用例；非阻塞。

## 交付提醒

`kaiming/test/history-cache.test.ts` 与 `kaiming/webapp/test/v6-slot-bound.test.ts` 是新增文件，提交时必须显式加入；不能用 `git commit -am` 代替。
