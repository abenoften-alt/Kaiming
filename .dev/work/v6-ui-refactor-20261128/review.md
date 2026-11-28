# V6 independent review

Date: 2026-11-28
Review range: `e46849f..bbc1a6e` (frontend/backend), then rework after the first review.
Reviewers: two independent read-only reviewer sessions; developer chat excluded.
Result: **passed** after rework. Two independent rounds: first round failed with 9 blocking findings; final round closed the last two and found no new blocking regression.

## Blocking findings (first pass)

### Frontend

1. `kaiming/webapp/src/v6/project/ProjectPage.tsx:339-340` — 完成/放弃 closed immediately with an empty explanation; no required note.
2. `kaiming/webapp/src/v6/project/ProjectPage.tsx:330-340` — terminal backlog items exposed the same open-item actions; no `backlog.reopen`.
3. `kaiming/webapp/src/v6/shell/ProjectRail.tsx:136-138` — archived session could not be restored (`onArchive(..., false)` never called).
4. `kaiming/webapp/src/v6/files/FilesPage.tsx:62-66` — `.slice(0, 4)` hid Worktrees 5+.
5. `kaiming/webapp/src/v6/project/ProjectPage.tsx:332` — spec references were one plain string, not file links.
6. `kaiming/webapp/src/v6/workspace/WorkspacePage.tsx:252` — cleanup dialog did not list the files that would be lost.
7. `kaiming/webapp/src/v6/chat/TaskLedger.tsx:233-237` — ledger member rows were not clickable; no member drawer.

### Backend

8. `kaiming/src/server/read-methods.ts:1131-1137` — worktree landing prediction ignored a dirty main checkout.
9. `kaiming/src/store/store.ts:2305-2306` — `project.list.residualCount` used a narrower predicate than `project.worktrees`.

## Non-blocking findings
- synchronous per-worktree Git calls on the server event loop;
- `session.list` Task lookup was N+1;
- detached-HEAD repository was reported as non-Git;
- `interaction.list` owner lookup was N+1 and untested;
- project task reports used raw `<pre>`;
- v6 browser tests did not cover destructive/interaction flows.

## Rework applied
- Blocking frontend items 1–7 addressed; backend items 8–9 addressed.
- N+1 lookups removed; detached-HEAD detection fixed; dirty paths returned and rendered; project report uses MarkdownView.
- Added a real Git worktree test with dirty main.

## Re-review rounds

- Round 2 (`ReviewV6Rework`): eight of nine blocking findings closed; two new blocking findings:
  - residualCount predicate still diverged from `project.worktrees`;
  - v6 read `session.rename` as nested `{session:{revision}}` instead of the actual top-level shape.
- Round 3 (`ReviewV6Final`): both closed, no new blocking regression. Non-blocking test gaps: no direct residual-parity test and no repeated-rename browser test.
- Result: **passed** for Review. Test/Settlement remain.

