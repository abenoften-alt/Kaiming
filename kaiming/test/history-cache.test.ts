import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearPiHistoryCache,
  readPiHistory,
  readPiHistoryTail,
} from '../src/server/history.ts';

const roots: string[] = [];

afterEach(() => {
  clearPiHistoryCache();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function root(): string {
  const value = mkdtempSync(join(tmpdir(), 'kaiming-history-'));
  roots.push(value);
  return value;
}

function marker(inputId: string): string {
  return JSON.stringify({
    type: 'custom',
    id: `m-${inputId}`,
    customType: 'kaiming.input-marker',
    data: { inputId },
  });
}

function message(id: string, text: string): string {
  return JSON.stringify({
    type: 'message',
    id,
    timestamp: 't',
    message: { role: 'user', content: [{ type: 'text', text }], timestamp: 1 },
  });
}

function historyFile(lines: readonly string[]): string {
  const file = join(root(), 'session.jsonl');
  writeFileSync(file, lines.join('\n') + '\n');
  return file;
}

describe('Pi history cache', () => {
  it('returns the parsed value until the file identity changes', () => {
    const file = historyFile([
      JSON.stringify({ type: 'session', id: 'h-1', cwd: '/p', version: 3 }),
      marker('i-1'),
      message('u-1', 'before'),
    ]);
    clearPiHistoryCache();

    const first = readPiHistory(file);
    const second = readPiHistory(file);
    expect(second).toBe(first);
    expect(first.records.map((record) => record.id)).toEqual(['m-i-1', 'u-1']);

    appendFileSync(file, `${message('u-2', 'after')}\n`);
    const third = readPiHistory(file);
    expect(third).not.toBe(first);
    expect(third.records.map((record) => record.id)).toEqual(['m-i-1', 'u-1', 'u-2']);
  });

  it('keys the projection by agentDir, not only by the history file', () => {
    const file = historyFile([
      JSON.stringify({ type: 'session', id: 'h-1', cwd: '/p', version: 3 }),
      marker('i-1'),
      JSON.stringify({
        type: 'message',
        id: 'u-1',
        message: {
          role: 'user',
          content: [{ type: 'image', data: 'aGVsbG8=', mimeType: 'image/png' }],
        },
      }),
    ]);
    clearPiHistoryCache();
    const first = readPiHistory(file, '/agent-a');
    const second = readPiHistory(file, '/agent-b');
    // The same bytes project to the same visible content, but the cache key includes the agent
    // directory: a different directory must not reuse the first parse's projection.
    expect(second).not.toBe(first);
  });

  it('invalidates a cached value when the file is truncated', () => {
    const file = historyFile([
      JSON.stringify({ type: 'session', id: 'h-1', cwd: '/p', version: 3 }),
      marker('i-1'),
      message('u-1', 'before'),
    ]);
    clearPiHistoryCache();
    expect(readPiHistory(file).records).toHaveLength(2);

    writeFileSync(file, `${JSON.stringify({ type: 'session', id: 'h-1', cwd: '/p', version: 3 })}\n`);
    const truncated = readPiHistory(file);
    expect(truncated.records).toEqual([]);
  });
});

describe('Pi history tail', () => {
  it('returns the same tail, input correlation, leaf and hasEarlier as a full read', () => {
    const lines = [JSON.stringify({ type: 'session', id: 'h-1', cwd: '/p', version: 3 })];
    for (let index = 0; index < 30; index += 1) {
      lines.push(marker(`i-${index}`));
      lines.push(message(`u-${index}`, `${'x'.repeat(20_000)}${index}`));
    }
    const file = historyFile(lines);
    const full = readPiHistory(file);
    const tail = readPiHistoryTail(file, 5);
    const fullTail = full.records.filter((record) => record.type === 'message').slice(-5);

    expect(tail.messages.map((record) => record.id)).toEqual(fullTail.map((record) => record.id));
    expect(tail.messages.map((record) => record.inputId)).toEqual(fullTail.map((record) => record.inputId));
    expect(tail.hasEarlier).toBe(true);
    expect(tail.leaf).toBe(full.records.at(-1)?.id ?? null);
    expect(tail.problems).toEqual([]);
  });

  it('keeps input correlation when the marker is before the first tail chunk', () => {
    const lines = [
      JSON.stringify({ type: 'session', id: 'h-1', cwd: '/p', version: 3 }),
      marker('i-all'),
    ];
    for (let index = 0; index < 40; index += 1) {
      lines.push(message(`u-${index}`, `${'y'.repeat(20_000)}${index}`));
    }
    const file = historyFile(lines);
    const full = readPiHistory(file);
    const tail = readPiHistoryTail(file, 5);
    expect(tail.messages.map((record) => record.id)).toEqual(['u-35', 'u-36', 'u-37', 'u-38', 'u-39']);
    expect(tail.messages.every((record) => record.inputId === 'i-all')).toBe(true);
    expect(tail.leaf).toBe(full.records.at(-1)?.id ?? null);
  });

  it('reports no earlier history when the whole file is exactly the snapshot limit', () => {
    const lines = [JSON.stringify({ type: 'session', id: 'h-1', cwd: '/p', version: 3 })];
    for (let index = 0; index < 100; index += 1) {
      lines.push(marker(`i-${index}`));
      lines.push(message(`u-${index}`, `${'w'.repeat(3_000)}${index}`));
    }
    const file = historyFile(lines);
    const tail = readPiHistoryTail(file, 100);
    expect(tail.messages).toHaveLength(100);
    expect(tail.hasEarlier).toBe(false);
  });

  it('does not accept a full-window of exactly limit messages as having earlier history', () => {
    const lines = [JSON.stringify({ type: 'session', id: 'h-1', cwd: '/p', version: 3 })];
    for (let index = 0; index < 30; index += 1) {
      lines.push(JSON.stringify({
        type: 'custom',
        id: `f-${index}`,
        customType: 'filler',
        data: { text: 'p'.repeat(10_000) },
      }));
    }
    lines.push(marker('i-1'));
    for (let index = 0; index < 100; index += 1) {
      lines.push(message(`u-${index}`, `${'q'.repeat(1_000)}${index}`));
    }
    const file = historyFile(lines);
    const tail = readPiHistoryTail(file, 100);
    expect(tail.messages).toHaveLength(100);
    expect(tail.hasEarlier).toBe(false);
  });
});

describe('Pi history tail fallback', () => {
  it('uses the full reader when the tail contains a malformed line', () => {
    const lines = [JSON.stringify({ type: 'session', id: 'h-1', cwd: '/p', version: 3 })];
    for (let index = 0; index < 30; index += 1) {
      lines.push(marker(`i-${index}`));
      lines.push(message(`u-${index}`, `${'z'.repeat(10_000)}${index}`));
    }
    lines.push('{not-json');
    const file = historyFile(lines);
    const tail = readPiHistoryTail(file, 5);
    expect(tail.messages.map((record) => record.id)).toEqual(['u-25', 'u-26', 'u-27', 'u-28', 'u-29']);
    expect(tail.problems.join(' ')).toContain('not JSON');
  });
});
