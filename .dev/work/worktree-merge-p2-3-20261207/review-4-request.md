# Review 4 scope

Re-review only the delta that closes Review 3:
- `useWorkspace.ts` `toSessionRow` includes `worktree`; `loadSessions` uses it.
- `backlog-store.ts` duplicate guard compares before/after duplicate counts without the introduced-key filter.
- tests: `v6-rail-worktree.test.tsx` mapping test; `backlog-store.test.ts` third-copy test.
Check no new blocking issue and that Review 3 findings are closed.
