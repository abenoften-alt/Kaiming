/**
 * Navigation-file budgets. `.dev/INDEX.md` is a discovery table and `.dev/PROJECT.md` is a
 * current-state snapshot; both are read by every new Session, so unbounded growth is a context and
 * drift tax. These checks are deliberately warnings only: they observe bytes, never rewrite files or
 * block Task completion.
 */
import { statSync } from 'node:fs';
import { join } from 'node:path';

export interface KnowledgeBudget {
  readonly path: string;
  readonly softLimit: number;
  readonly hardLimit: number;
}

export const KNOWLEDGE_BUDGETS: readonly KnowledgeBudget[] = [
  { path: '.dev/INDEX.md', softLimit: 8 * 1024, hardLimit: 16 * 1024 },
  { path: '.dev/PROJECT.md', softLimit: 12 * 1024, hardLimit: 24 * 1024 },
];

/**
 * Return deterministic, non-blocking warnings for navigation files above their budgets. Missing or
 * unreadable files produce no warning: this is an advisory check, not a file-integrity gate.
 */
export function knowledgeBudgetWarnings(cwd: string): readonly string[] {
  const warnings: string[] = [];
  for (const budget of KNOWLEDGE_BUDGETS) {
    let bytes: number;
    try {
      const stat = statSync(join(cwd, budget.path));
      if (!stat.isFile()) continue;
      bytes = stat.size;
    } catch {
      continue;
    }
    if (bytes > budget.hardLimit) {
      warnings.push(
        `${budget.path} is ${String(bytes)} bytes, above its ${String(budget.hardLimit)}-byte hard warning budget; keep it to navigation/current-state only and move implementation detail or history to the authoritative spec or .dev/work/ (non-blocking warning)`,
      );
    } else if (bytes > budget.softLimit) {
      warnings.push(
        `${budget.path} is ${String(bytes)} bytes, above its ${String(budget.softLimit)}-byte soft warning budget; keep it to navigation/current-state only and move implementation detail or history to the authoritative spec or .dev/work/ (non-blocking warning)`,
      );
    }
  }
  return warnings;
}
