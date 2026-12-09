# Telegram Bridge 一期 独立 Test

## Verdict

**passed**

## Commands and results

- `npm --prefix kaiming test -- test/bridge-state.test.ts test/bridge-runner.test.ts test/bridge-rpc.test.ts test/bridge-telegram.test.ts test/bridge-e2e.test.ts` → **5 files / 26 tests passed**。
- `npm --prefix kaiming run typecheck` → **12 diagnostics，全部为既有无关项**（`test/web-i18n-keys.test.ts` 7、`webapp/src/v6/i18n/catalog.ts` 5）；`src/bridge/**` 与 `test/bridge-*.test.ts` **0 diagnostics**。
- Startup smoke：真实 `node src/bridge/main.ts` + 本地假 RPC/Telegram → `ready`、处理 update、`getUpdates offset = updateId + 1`、SIGTERM exit 0、锁释放；无外网流量。
- 429：`TelegramError(429, retryAfter=7)` 从卡片发送冒泡出 `syncOnce`；真实 pollLoop 在 `pollMs=500` 下等待 `retry_after=1`，`project.list` 间隔 **1006ms**，随后成功。
- 普通卡片错误：400 只隔离该卡，其他卡片继续发送；下一轮重试成功。

## Negative controls（13/13）

非白名单 callback、VERSION_CONFLICT、INTERACTION_STALE、REQUEST_CONFLICT、重复 update id、corrupt state、单项目 `interaction.list` 失败隔离、稳定 `bridge-answer:<id>:<revision>`、slash 开头 input reply、group/channel callback、CSRF 403 一次重登、非 CSRF 403 不重试、持续 401 有界。

## Not executed

真实 Telegram Bot 人工门禁、真实代理、长跑 soak。真实 Bot 仍需手动验证。
