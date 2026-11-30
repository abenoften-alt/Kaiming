# v6 chat polish test record

Date: 2026-11-30  
Task: v6-chat-polish-20261130  
Verification profile: `visual`  
Environment: macOS arm64, Node 24, Playwright Chromium, live workbench at 127.0.0.1:4173.

## Checks

| Check | Result |
|---|---|
| `npm --prefix webapp run typecheck` | pass |
| `npm --prefix webapp run build` | pass |
| `npx playwright test browser/v6.spec.ts browser/smoke.spec.ts --reporter=line` | 13 / 13 pass |
| Manual chat render at 1440 | `.dev/work/v6-chat-polish-20261130/chat-after.png` |

## Observed changes

- Assistant tool calls are collapsed into one-line rows; arguments only appear after expansion.
- Tool result rows are compact and no longer expose raw bodies by default.
- Thinking rows use the same compact rhythm as the prototype.
- Left rail menus have icons and a clearer active indicator.
- Task ledger empty state is centered instead of looking like an empty panel.
- Desktop ledger no longer shows a redundant close button.
- Header token chip says “占用未知” when the model window/percentage is unavailable instead of rendering misleading dashes.

## Limits

- This is a `visual` profile: no behavioral tests were added for collapse/expand.
- The live project has no Task on the current chat session, so ledger detail layout is not exercised in the screenshot.

## Second-round fixes

- Historical tool calls show idle; only live calls show running.
- Token chip is clipped inside its 280px cap.
- Rail hover actions overlay the row, so session titles keep the full width.
- Tool rows show a rotating `›` expand affordance.
- Removed dead CSS selectors.

Re-verified after fixes:

- `npm --prefix webapp run typecheck` pass
- `npm --prefix webapp run build` pass
- `npx playwright test browser/v6.spec.ts browser/smoke.spec.ts --reporter=line` 13/13
- Updated screenshot: `.dev/work/v6-chat-polish-20261130/chat-after.png`
