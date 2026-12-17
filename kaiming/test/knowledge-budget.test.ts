import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { KNOWLEDGE_BUDGETS, knowledgeBudgetWarnings } from '../src/runtime/knowledge-budget.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function root(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kaiming-navigation-budget-'));
  dirs.push(dir);
  return dir;
}

function writeSized(dir: string, rel: string, bytes: number): void {
  const path = join(dir, rel);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, 'x'.repeat(bytes), 'utf8');
}

describe('navigation budget warnings', () => {
  it('uses deterministic documented soft and hard budgets', () => {
    expect(KNOWLEDGE_BUDGETS).toEqual([
      { path: '.dev/INDEX.md', softLimit: 8 * 1024, hardLimit: 16 * 1024 },
      { path: '.dev/PROJECT.md', softLimit: 12 * 1024, hardLimit: 24 * 1024 },
    ]);
  });

  it('warns at soft/hard thresholds for both navigation files', () => {
    const softIndex = root();
    writeSized(softIndex, '.dev/INDEX.md', 8 * 1024 + 1);
    writeSized(softIndex, '.dev/PROJECT.md', 24 * 1024 + 1);
    const first = knowledgeBudgetWarnings(softIndex);
    expect(first).toHaveLength(2);
    expect(first[0]).toContain('.dev/INDEX.md');
    expect(first[0]).toContain('soft warning budget');
    expect(first[1]).toContain('.dev/PROJECT.md');
    expect(first[1]).toContain('hard warning budget');
    expect(first.join(' ')).toContain('non-blocking');

    const hardIndex = root();
    writeSized(hardIndex, '.dev/INDEX.md', 16 * 1024 + 1);
    writeSized(hardIndex, '.dev/PROJECT.md', 12 * 1024 + 1);
    const second = knowledgeBudgetWarnings(hardIndex);
    expect(second).toHaveLength(2);
    expect(second[0]).toContain('hard warning budget');
    expect(second[1]).toContain('soft warning budget');
  });

  it('treats exact soft limit as within budget and missing or non-file paths as no warning', () => {
    const dir = root();
    writeSized(dir, '.dev/INDEX.md', 8 * 1024);
    writeSized(dir, '.dev/PROJECT.md', 12 * 1024);
    expect(knowledgeBudgetWarnings(dir)).toEqual([]);

    const fresh = root();
    expect(knowledgeBudgetWarnings(fresh)).toEqual([]);

    const nonFile = root();
    mkdirSync(join(nonFile, '.dev', 'INDEX.md'), { recursive: true });
    mkdirSync(join(nonFile, '.dev', 'PROJECT.md'), { recursive: true });
    expect(knowledgeBudgetWarnings(nonFile)).toEqual([]);
  });

  it('warns independently in a worktree-like cwd, never reading the main project', () => {
    const main = root();
    const worktree = root();
    writeSized(main, '.dev/INDEX.md', 32 * 1024);
    writeSized(worktree, '.dev/INDEX.md', 8 * 1024 + 1);

    const warnings = knowledgeBudgetWarnings(worktree);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('soft warning budget');
  });
});
