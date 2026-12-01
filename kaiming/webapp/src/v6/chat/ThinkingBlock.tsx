import type { JSX } from 'react';
import { StateGlyph } from '../design/Icon';

/**
 * Reasoning is present but never shouting. While it streams, the one-line summary carries the
 * tail (the current thought) and a live glyph; afterwards it collapses to a word count. Expanding
 * is still possible, but the transcript does not pay a card's height for a finished deliberation.
 */
export function ThinkingBlock({ text, live }: { readonly text: string; readonly live: boolean }): JSX.Element {
  const tail = text.slice(-50).replace(/\s+/g, ' ');
  if (live) {
    return (
      <details className="think live">
        <summary>
          <span className="state-live"><StateGlyph kind="run" size={12} /></span>
          <span className="b5">思考中</span>
          <span className="think-tail ell">{tail === '' ? '…' : tail}</span>
        </summary>
        <div className="think-b">{text}</div>
      </details>
    );
  }
  return (
    <details className="think">
      <summary>
        <span className="think-mark" aria-hidden="true">✻</span>
        <span>思考 · {text.length} 字</span>
      </summary>
      <div className="think-b">{text}</div>
    </details>
  );
}
