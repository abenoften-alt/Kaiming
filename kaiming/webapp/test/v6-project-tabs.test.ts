import { describe, expect, it } from 'vitest';
import type { ProjectRow } from '../src/v6/data/useWorkspace';
import { addProjectTab, addProjectTabToNav, removeProjectTab, stableProjectTabs } from '../src/v6/shell/TopBar';

function project(projectId: string, overrides: Partial<ProjectRow> = {}): ProjectRow {
  return {
    projectId,
    realPath: `/work/${projectId}`,
    revision: 1,
    directoryExists: true,
    sessionCount: 1,
    taskCount: 0,
    lastActivityAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('stableProjectTabs', () => {
  it('keeps the stored order when the active project changes', () => {
    const projects = [
      project('first'),
      project('second'),
      project('third'),
    ];
    expect(stableProjectTabs(projects, ['first', 'second', 'third']).map((row) => row.projectId))
      .toEqual(['first', 'second', 'third']);
    // The resolver has no active-project parameter: a highlight cannot reorder the list.
    expect(stableProjectTabs(projects, ['first', 'second', 'third'])).toHaveLength(3);
  });

  it('resolves ids in the given order, ignores missing rows and never invents rows', () => {
    const projects = [project('a'), project('b')];
    expect(stableProjectTabs(projects, ['b', 'gone', 'a']).map((row) => row.projectId)).toEqual(['b', 'a']);
    expect(stableProjectTabs(projects, []).map((row) => row.projectId)).toEqual([]);
  });

  it('does not de-duplicate by activity or running state', () => {
    const projects = [
      project('idle', { runningSessions: 0, pendingDecisions: 0, lastActivityAt: '2026-11-01T10:00:00.000Z' }),
      project('busy', { runningSessions: 3, pendingDecisions: 2, lastActivityAt: '2026-12-02T10:00:00.000Z' }),
    ];
    expect(stableProjectTabs(projects, ['idle', 'busy']).map((row) => row.projectId)).toEqual(['idle', 'busy']);
  });
});

describe('project tab set changes', () => {
  it('appends a new active project without moving any existing tab', () => {
    expect(addProjectTab(['a', 'b', 'c'], 'd')).toEqual(['a', 'b', 'c', 'd']);
    expect(addProjectTab(['a', 'b', 'c', 'd'], 'e')).toEqual(['a', 'b', 'c', 'e']);
    expect(addProjectTab(['a', 'b', 'c', 'd'], 'a')).toEqual(['a', 'b', 'c', 'd']);
  });

  it('removes exactly the requested tab and keeps the last one', () => {
    expect(removeProjectTab(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
    expect(removeProjectTab(['a'], 'a')).toEqual(['a']);
    expect(removeProjectTab(['a', 'b'], 'outside')).toEqual(['a', 'b']);
  });

  it('adds from the switcher without evicting a tab at the cap', () => {
    expect(addProjectTabToNav(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(addProjectTabToNav(['a'], 'a')).toEqual(['a']);
    expect(addProjectTabToNav(['a', 'b', 'c', 'd'], 'e')).toEqual(['a', 'b', 'c', 'd']);
  });

  it('never moves the active project when the set is full', () => {
    const next = addProjectTab(['a', 'b', 'c', 'd'], 'e');
    expect(next.indexOf('a')).toBe(0);
    expect(next.indexOf('b')).toBe(1);
    expect(next.indexOf('c')).toBe(2);
    expect(next).toContain('e');
  });
});
