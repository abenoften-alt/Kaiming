# Commit plan

Commit only after Review and Test pass, in logical units:

1. `feat: merge retained worktree branches from workspace`
   - host merge preview/merge, merge session, reconcile recovery, schema/backlog allocation
   - backend tests and technical docs
2. `feat(v6): surface worktree context in chat and rail`
   - WorktreeBadge, chat header, rail marker, workspace merge entry/button, i18n/styles
   - webapp tests and ui-design update
3. `docs: settle worktree merge and workflow rules`
   - AGENTS.md, gap-register/agents-and-tools notes, `.dev/work/worktree-merge-p2-3-20261207/`

Do not include unrelated files. Do not end with a dirty worktree.
