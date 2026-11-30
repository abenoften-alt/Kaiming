import { describe, expect, it } from 'vitest';
import { describeToolCall } from '../src/v6/chat/tool-summary';

describe('v6 tool summary', () => {
  it('uses meaningful arguments for common tools', () => {
    expect(describeToolCall('read', { path: 'src/a.ts' })).toBe('src/a.ts');
    expect(describeToolCall('bash', { command: 'npm test' })).toBe('npm test');
    expect(describeToolCall('inspect', { op: 'status' })).toBe('status');
    expect(describeToolCall('task', { op: 'dispatch', taskId: 't-1', phase: 'develop' })).toBe('dispatch · t-1 · develop');
  });

  it('falls back to compact key/value pairs for unknown tools', () => {
    expect(describeToolCall('unknown', { foo: 'bar', count: 2 })).toBe('foo bar · count 2');
  });
});
