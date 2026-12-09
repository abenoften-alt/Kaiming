# Telegram Bridge 一期 Implementation Summary

## Delivered

- `kaiming/src/bridge/types.ts`: bridge config, project/interaction/task views, persisted state, Telegram update types, RPC/Telegram ports.
- `kaiming/src/bridge/rpc-client.ts`: public RPC client using `auth.login` cookie + CSRF; paginated `project.list`; `interaction.list`; `task.get`; `session.get`; `task.list`; stable `interaction.respond` request id; one re-login retry on 401/CSRF failure. Workbench RPC never uses `TG_PROXY_URL`.
- `kaiming/src/bridge/state-store.ts`: `state.json` with 0700 dir/0600 file, atomic write, corrupt-file quarantine, startup write probe, cursor/focus/message mapping.
- `kaiming/src/bridge/runner.ts`: poll diff, card rendering, edits on revision change, stale removal, callback/input replies, project/status/asks commands, per-project poll-failure isolation, per-card send isolation with 429 rethrow, duplicate update suppression, private-chat checks.
- `kaiming/src/bridge/telegram.ts`: Bot API adapter with long polling, inline keyboards, message edits, callback answers, 429 retry-after, optional `undici` proxy.
- `kaiming/src/bridge/main.ts`: environment config, whitelisted private chat validation, single-instance lock with freshness guard, startup login/getMe, poll and Telegram loops with documented backoff, `offset = updateId + 1`, shutdown.
- `kaiming/package.json` / `package-lock.json`: `bridge` script; `undici` dependency for proxy support.
- `docs/technicalnew/telegram-bridge.md`: `TG_CHAT_ID`, private-chat boundary, stable answer request id, 4000 UTF-16 limit.

## Behavior

- All projects with `pendingDecisions > 0` are polled every `KAIMING_BRIDGE_POLL_MS` (default 2000 ms); `project.list` is paginated.
- New pending interactions become Telegram cards; disappearing interactions become `已处理或已失效`; revision changes edit the same card; `REQUEST_CONFLICT` is treated as stale.
- `confirm` sends `{confirmed:boolean}`, `select`/`input` send `{value:string}`; `expectedRevision` is the persisted revision; write `requestId` is `bridge-answer:<id>:<revision>`.
- Old buttons remain answerable after restart while the map exists; missing/corrupt mappings only report failure.
- Non-whitelisted users, group/channel messages and callbacks, and malformed callbacks are ignored.
- Bridge never opens SQLite and never changes Server, Store, auth, RPC, Task rules or schema.

## Verification run

- `npm --prefix kaiming run typecheck`: bridge/test-bridge diagnostics **0**; 12 pre-existing unrelated diagnostics remain in `test/web-i18n-keys.test.ts` (7) and `webapp/src/v6/i18n/catalog.ts` (5), both untouched.
- `npm --prefix kaiming test -- test/bridge-state.test.ts test/bridge-runner.test.ts test/bridge-rpc.test.ts test/bridge-telegram.test.ts test/bridge-e2e.test.ts`: **5 files / 26 tests passed**.
- Startup smoke `node src/bridge/main.ts` under Node strip-only: parses, reads config, reaches `fetch failed` against a closed local URL; no TypeScript syntax error. `npm run bridge` is wired the same way.
- Independent Test: 25 tests + 13 negative-control probes passed, including duplicate updates, corrupt state, per-project poll failure, stable request id, slash-prefixed input replies, private-chat filtering, browser-different `REQUEST_CONFLICT`, 429 card backoff.
- Not run: real Telegram Bot manual gate, real proxy, long-run soak.

## Known limits / notes

- `answeredBy` remains `local`; browser and Telegram are not distinguishable in audit.
- Telegram cards are private-chat only; `TG_CHAT_ID` must be a whitelisted positive user id.
- Telegram edit failures are logged; the interaction fact is not rolled back.
- `undici` is a new direct dependency solely for `ProxyAgent`.
- The bridge is a separate process; restart the workbench only for docs/config changes, not for the bridge itself.
