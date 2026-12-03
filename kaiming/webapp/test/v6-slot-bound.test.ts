import { describe, expect, it } from 'vitest';
import { emptySlot, MAX_TRANSCRIPT_MESSAGES, slotReducer } from '../src/v6/data/slot';

describe('v6 transcript working set', () => {
  it('keeps liveKeys bounded with the item window', () => {
    let slot = emptySlot();
    for (let index = 0; index <= MAX_TRANSCRIPT_MESSAGES; index += 1) {
      slot = slotReducer(slot, {
        type: 'frame',
        frame: {
          type: 'pi',
          seq: index,
          event: { type: 'message_start', message: { role: 'assistant', content: [] } },
        },
      });
    }
    expect(slot.items).toHaveLength(MAX_TRANSCRIPT_MESSAGES);
    expect(slot.liveKeys.size).toBe(MAX_TRANSCRIPT_MESSAGES);
    expect(slot.liveKeys.has('live-0')).toBe(false);
  });
});
