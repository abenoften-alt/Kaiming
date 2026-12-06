# 沙箱共享缓存与 tempRoot 生命周期：独立 Review

日期：2026-12-06
审阅对象：`.dev/work/sandbox-cache-lifecycle-20261205/plan.md` 与当前工作树
验证档：`broad`
审阅结论：**passed**（首轮 needs_fix，修复后复审通过）

## 首轮发现与处置

1. **P1 已取消 Task 的早返回不清理**  
   `store.controlTask` 对没有未完成成员的 Task 直接写 `cancelled`，`runner.controlTask` 在早返回分支跳过清理。  
   修复：`intent.status === 'cancelled'` 且命令为 `cancel` 时调用 `cleanupTerminalTask`；`paused` 保留给 resume。  
   新增定向测试：fake `controlTask` 返回 cancelled，断言 `dispose('s-x')` 与 `s-x`/`t-x` 均删除；旧实现会失败。
2. **P2 TTL 用错时间源**  
   `sessions.updatedAt` 只随绑定/改名/归档变化，不随输入活动更新；旧实现会把最近仍在聊的会话当 24h idle 清理。  
   修复：`temp-cleanup` 取 session 与全部 `session_inputs.updatedAt` 的最新值；Task 再合并成员 session 的活动。  
   测试新增 `s-recent`（旧 session 时间 + 新 input 时间）必须保留。
3. **P3 测试依赖 readdir 顺序**  
   Task 成员曾同时被独立扫描，删除顺序不同会翻转计数。  
   修复：成员改为不被独立扫描的 `s-member`，顺序断言排序；结果改为顺序无关。
4. **P3 负向断言空洞**  
   `cache`/`probe-1` 可能被删除但 id 检查返回 false，测试仍通过。  
   修复：sweep 后断言 `existsSync(cache/freshOrphan/unrelated)`；非法 id 用真实 sibling `s-keep` 断言仍存在。
5. **P3 explicit tempRoot 的缓存默认**  
   代码在显式 `tempRoot` 且无 `cacheRoot` 时使用 `<tempRoot>/toolchains`；正式 Server 不传 `tempRoot`，使用持久默认根。  
   处置：保留为测试/嵌入隔离行为，已在技术文档说明；不影响产品 Server。

## 复审确认

- `runner.controlTask` 的 immediate `cancelled` 与 `cancelling` 路径都恰好清理一次；pause/resume 不清理。
- TTL 的 session/input 与 task/member 活动聚合正确；`s-recent` 负向控制会拒绝旧实现。
- 清理测试的顺序、存在性与非法 id 控制可真实失败。
- 首轮已确认正确：secret 硬拒绝先于 allowlist、`TMPDIR` 保留、计算型 env 覆盖、角色 scope、extra root 内 private 拒绝、dispose-before-rm、processing/queued 跳过、执行前 tempDir 重建。

## 未覆盖 / 非阻断

- Task **end** hook（`task-tools.endOp → cleanupTask`）没有 spy 测试；cancel 已覆盖。
- `KAIMING_SANDBOX_WRITABLE_ROOTS` / `KAIMING_SANDBOX_EXTRA_ENV` 的 env 解析未由真实服务 `.env` 启动覆盖；实现路径已读代码确认。
- 真实内核测试只在 macOS `sandbox-exec` 执行；Linux `bwrap` 未复跑。
- 共享缓存是性能设施，不是跨 Task 安全隔离；文档已写明。

## P2/P3 追加复核（2026-12-06）

- **P2 canonical**：`canonicalForCreation()` 先 canonical 最近存在祖先再拼缺失段，overlap 校验在 mkdir 之前；mkdir 后再次 canonical 写入 runtime。缺失 cacheRoot 位于 dataDir 内的测试是真实负向控制。passed。
- **P2 secret**：key 归一为大写，pattern 覆盖 `API_KEY/AUTH_?TOKEN/TOKEN/SECRET/PASSWORD/PASSWD/PRIVATE_KEY`，补 `KAIMING_ENV_FILE`；小写 `npm_config__authtoken`、`AWS_SECRET_ACCESS_KEY` 均被拒绝。passed。
- **P2 read-only env**：`toolchainEnv` 只存在于 settler 与 workspace-write 角色；chief/reviewer/investigator 为 undefined，保留宿主 XDG。passed。
- **P3**：sweep timer 在 close 清理；`cleanupTaskTemp` 按实际删除返回并计数；off spawnHook 重建 tempDir；archive(false) 不清 cleanup。passed。

追加 verdict：**passed**。仅保留非阻断覆盖项：Task end spy、env 解析非法值日志、Linux bwrap。
