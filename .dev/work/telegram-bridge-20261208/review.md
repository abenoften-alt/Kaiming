# Telegram Bridge 一期 独立 Review

## Verdict

**passed**（两轮；第二轮修复后无 blocking findings）

## Reviewed

- `kaiming/src/bridge/{types,rpc-client,state-store,runner,telegram,main}.ts`
- `kaiming/test/bridge-{state,runner,rpc,telegram,e2e}.test.ts`
- `kaiming/package.json`、`kaiming/package-lock.json`
- `docs/technicalnew/telegram-bridge.md` 与 Plan

## Evidence

- `npm --prefix kaiming test -- test/bridge-state.test.ts test/bridge-runner.test.ts test/bridge-rpc.test.ts test/bridge-telegram.test.ts test/bridge-e2e.test.ts` → **5 files / 26 tests passed**。
- `npm --prefix kaiming run typecheck` → bridge/test-bridge 诊断 **0**；既有 12 条无关诊断在 `test/web-i18n-keys.test.ts` 与 `webapp/src/v6/i18n/catalog.ts`，未改动。
- Startup smoke：`node src/bridge/main.ts` 在 strip-only Node 下通过解析并执行到 `fetch failed`；`npm --prefix kaiming run bridge` 同样。
- 锁/配置 smoke：新鲜 lock 不被抢；旧 lock 可回收；只读 state dir 启动失败；非白名单/群组 `TG_CHAT_ID` 被拒绝。

## Blocking findings closed

1. TypeScript parameter properties 导致 `npm run bridge` 无法在 strip-only Node 启动 → 全部改为显式字段。
2. `TG_PROXY_URL` 被误用于工作台 RPC，可能把访问口令/Cookie 发给 Telegram 代理 → RPC 固定直连，代理只给 Telegram。
3. 新增 e2e 测试的 `stopInput` 非法状态导致 typecheck 失败 → 改为 `stopped`。
4. `/` 开头的 input reply 被当成命令 → reply 映射优先。
5. `REQUEST_CONFLICT` 未按契约标记失效 → 加入 `isStale`。
6. 429 卡片发送被 per-card catch 吞掉 → `retryAfter` 重新抛出；普通卡片错误仍隔离。
7. Telegram `offset` 差一 → `updateId + 1`。
8. 锁新鲜度竞态、state dir 启动写权限、UTF-16 截断、私聊边界等已收口。

## Residual non-blocking

- 回答完成后的收尾编辑（`finish`/`markStale`/`editFailure`/`safeAnswer`）遇到 429 只记录并在下一轮重试，不按 `retry_after` 主动等待；不丢交互事实。
- 真实 Telegram Bot、真实代理、长跑 soak 未执行。
