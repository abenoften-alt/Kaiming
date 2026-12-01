# v6 手动压缩面板对齐旧页面 settlement

- Task: `v6-compaction-parity-20261202`
- Plan: `.dev/work/v6-compaction-parity-20261202/plan.md`
- Implementation: `.dev/work/v6-compaction-parity-20261202/implementation.md`
- Test: `.dev/work/v6-compaction-parity-20261202/test.md`（独立 `CompactionTest`，`passed`，含负向控制）
- Review: `.dev/work/v6-compaction-parity-20261202/review.md`（独立 `CompactionReview`，`passed`）
- Profile: `focused`
- Completion gate: 本次提交完成后生效。

## 稳定事实

- v6 不再有独立“压缩”按钮；上下文 chip 本身是按钮，点击打开面板，与旧页面一致。
- 面板显示已用 / 窗口 / 占比 / 自动压缩 / 估算说明 / “立即压缩”。
- 运行中、无实例、压缩中禁用“立即压缩”并说明原因；运行中仍可打开面板查看占用。
- 点击调用既有 `session.compact`，六种结果文案；服务端语义未改。
- `key={sessionId}` 保证切会话时面板与旧结果清空；`v6-ctx-pop` 避免 classic `.ctx-pop` 命中。

## 验证

- typecheck、build、4 文件 / 17 用例通过。
- 4173 live idle prepdex：面板内容正确；fetch 模拟 `session.compact` 返回 `compacted 257k→100k`，显示“已压缩：257k → 100k”；未触发真实摘要。
- 无实例会话：面板可打开，action disabled，原因正确；切回 prepdex 后旧结果消失。
- 运行中禁用条件由 `activity`/`compacting` 代码核对；当前没有可制造的运行中会话。
- 独立 Review 非阻塞：面板/禁用/切会话尚无自动化组件覆盖，`aria-label` 未包含可见读数，面板 top 与 header 基准略有偏差；均为后续细节。

## 已知边界

- 未对真实 Pi 会话调用 compaction；UI 通过模拟响应验证。
- 不改自动压缩、服务端 RPC、项目切换/浏览/文件链接；不改 classic 页面。
