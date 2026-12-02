import { describe, expect, it } from 'vitest';
import type { ProjectRow } from '../src/v6/data/useWorkspace';
import { pickProjectTabs } from '../src/v6/shell/TopBar';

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

describe('pickProjectTabs', () => {
  it('keeps the current project first, then running/pending, then recent, capped at three', () => {
    const projects = [
      project('current', { lastActivityAt: '2026-11-30T10:00:00.000Z' }),
      project('running', { lastActivityAt: '2026-11-29T10:00:00.000Z', runningSessions: 2 }),
      project('waiting', { lastActivityAt: '2026-12-01T09:00:00.000Z', pendingDecisions: 1 }),
      project('recent', { lastActivityAt: '2026-12-01T11:00:00.000Z' }),
      project('older', { lastActivityAt: '2026-11-01T10:00:00.000Z' }),
    ];
    expect(pickProjectTabs(projects, 'current').map((row) => row.projectId))
      .toEqual(['current', 'waiting', 'running']);
  });

  it('fills idle slots with recent projects even when none are running', () => {
    const projects = [
      project('old', { lastActivityAt: '2026-11-01T10:00:00.000Z' }),
      project('new', { lastActivityAt: '2026-12-02T10:00:00.000Z' }),
      project('current', { lastActivityAt: '2026-11-20T10:00:00.000Z' }),
      project('middle', { lastActivityAt: '2026-11-15T10:00:00.000Z' }),
    ];
    expect(pickProjectTabs(projects, 'current').map((row) => row.projectId))
      .toEqual(['current', 'new', 'middle']);
  });

  it('works without an open project and does not duplicate input rows', () => {
    const projects = [
      project('same', { runningSessions: 1 }),
      project('same', { runningSessions: 1 }),
      project('other'),
    ];
    expect(pickProjectTabs(projects, null, 2).map((row) => row.projectId)).toEqual(['same', 'other']);
  });
});
