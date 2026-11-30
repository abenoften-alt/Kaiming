import type { JSX } from 'react';
import { useMemo } from 'react';
import MarkdownIt from 'markdown-it';

const markdownIt = new MarkdownIt({ breaks: true, linkify: true });

export function renderMarkdown(text: string): string {
  return markdownIt.render(text);
}

export function Markdown({ text }: { text: string }): JSX.Element {
  const blocks = useMemo(() => splitTopLevelFences(text), [text]);
  return (
    <>
      {blocks.map((block, index) => block.kind === 'fence'
        ? <pre key={`${index}:${block.code.length}:${block.code.slice(-24)}`} className="pre markdown-code"><code>{block.code}</code></pre>
        : <div key={index} className="markdown-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(block.text) }} />)}
    </>
  );
}

interface TextBlock { kind: 'text'; text: string }
interface FenceBlock { kind: 'fence'; code: string; language: string }

/** Split into top-level text runs and fenced code so streaming keeps an unclosed fence growing. */
export function splitTopLevelFences(text: string): ReadonlyArray<TextBlock | FenceBlock> {
  const blocks: Array<TextBlock | FenceBlock> = [];
  let rest = text;
  for (;;) {
    const open = /(^|\n)```(\w*)[^\n]*\n/.exec(rest);
    if (open === null || open.index === undefined) {
      if (rest !== '') blocks.push({ kind: 'text', text: rest });
      break;
    }
    const before = rest.slice(0, open.index);
    if (before !== '') blocks.push({ kind: 'text', text: before });
    const afterOpen = rest.slice(open.index + open[0].length);
    const close = afterOpen.indexOf('\n```');
    if (close === -1) {
      blocks.push({ kind: 'fence', code: afterOpen.replace(/\n$/, ''), language: open[2] ?? '' });
      break;
    }
    blocks.push({ kind: 'fence', code: afterOpen.slice(0, close).replace(/\n$/, ''), language: open[2] ?? '' });
    rest = afterOpen.slice(close + 4);
  }
  return blocks;
}
