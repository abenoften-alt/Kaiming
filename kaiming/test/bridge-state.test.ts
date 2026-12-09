import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { answerData, parseAnswerData, parseProjectData, projectData, truncate } from '../src/bridge/callback.ts';
import { StateStore } from '../src/bridge/state-store.ts';
import { emptyState, type BridgeState } from '../src/bridge/types.ts';

const cleanups: string[] = [];

afterEach(() => {
  for (const dir of cleanups.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function root(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kaiming-bridge-state-'));
  cleanups.push(dir);
  return dir;
}

describe('bridge state', () => {
  it('round-trips the cursor, focus and old-button mapping with a private file', () => {
    const dir = root();
    const store = new StateStore(dir);
    const state: BridgeState = {
      ...emptyState(),
      telegram: { updateId: 77 },
      focus: { '42': 'p-1' },
      messages: {
        'q-1': { chatId: 42, messageId: 9, projectId: 'p-1', revision: 3, method: 'select', options: ['A', 'B'] },
      },
    };
    store.save(state);

    expect(store.load()).toEqual(state);
    expect(statSync(store.path).mode & 0o777).toBe(0o600);
  });

  it('moves a corrupt state aside and starts empty', () => {
    const dir = root();
    const store = new StateStore(dir);
    store.save({ ...emptyState(), telegram: { updateId: 1 } });
    writeFileSync(store.path, '{not json', 'utf8');

    expect(store.load()).toEqual(emptyState());
    expect(existsSync(store.path)).toBe(false);
    expect(readdirSync(dir).some((name) => name.startsWith('state.json.corrupt-'))).toBe(true);
  });
});

describe('bridge callback codecs', () => {
  it('keeps callback data short and rejects malformed values', () => {
    expect(answerData('q-abcdef123456', 2)).toBe('a:q-abcdef123456:2');
    expect(parseAnswerData('a:q-abcdef123456:2')).toEqual({ interactionId: 'q-abcdef123456', index: 2 });
    expect(parseAnswerData('a::1')).toBeNull();
    expect(parseAnswerData('a:q-1:x')).toBeNull();
    expect(parseAnswerData('p:p-1')).toBeNull();
    expect(projectData('p-1')).toBe('p:p-1');
    expect(parseProjectData('p:p-1')).toBe('p-1');
    expect(parseProjectData('p:')).toBeNull();
  });

  it('truncates by UTF-16 units without splitting a surrogate pair', () => {
    expect(truncate('abcdef', 5)).toBe('abcd…');
    expect(truncate('😀😀😀', 2)).toBe('…');
    expect(truncate('😀😀😀', 4)).toBe('😀…');
    expect(truncate('abc', 10)).toBe('abc');
  });
});
