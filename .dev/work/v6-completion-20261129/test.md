# v6 completion test report

Date: 2026-11-30  
Task: v6-completion-20261129  
Verification profile: `broad`  
Environment: macOS arm64, Node 24, Vitest 3.2.7, Playwright Chromium, temporary harness data dirs.

## Independent Test

Commands from `kaiming/`:

| Command | Result |
|---|---|
| `npm --prefix webapp run typecheck` | pass |
| `npm --prefix webapp run build` | pass |
| `npm --prefix webapp test` | 24 files / 157 tests pass |
| `npx playwright test browser/v6.spec.ts browser/v6-completion.spec.ts browser/smoke.spec.ts --reporter=line` | 16 / 16 pass |

Browser evidence:

- Session row actions: rename, archive, restore and cleanup via real server round-trips.
- Cleanup is keyboard-activated from the focused action button and requires confirmation.
- Attachments: one image plus five documents accepted; seventh rejected with “一条消息最多 6 个附件。”; removal works.
- Streaming: stub model sends four chunks with delay; partial text appears before completion, final text appears once, no duplicate streaming entry.
- Classic smoke remains 10/10; v6 route/overflow/onboarding remains 3/3.

## Unit coverage

- `v6-stream-model.test.ts`: text/thinking deltas, tool call deltas, tool call/result upsert, authoritative replacement, unknown/business frames, prose containing `stream.resync`.
- `v6-transcript-content.test.ts`: multiple document markers in one text block, malformed document metadata, compact summaries for image/document/tool.
- `v6-isolation.test.ts`: v6 tree remains isolated from classic imports.

## Limits

- No real model call; streaming uses the harness stub.
- No visual dark-theme regression; dark remains deferred.
- Worktree raw bytes and i18n remain deferred.
