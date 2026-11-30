import type { JSX } from 'react';
import { useMemo, useState, useEffect } from 'react';
import MarkdownIt from 'markdown-it';
import { hasLanguage, highlightToHtml } from './highlight';

const markdownIt = new MarkdownIt({ breaks: true, linkify: true });

export function renderMarkdown(text: string): string {
  return markdownIt.render(text);
}

interface CodeBlockProps {
  code: string;
  language: string;
}

function CodeBlock({ code, language }: CodeBlockProps): JSX.Element {
  const [html, setHtml] = useState<string | null>(() => highlightToHtml(code, language) || null);
  useEffect(() => {
    if (html !== null) return;
    const handle = window.setTimeout(() => {
      if (hasLanguage(language)) setHtml(highlightToHtml(code, language));
    }, 0);
    return () => window.clearTimeout(handle);
  }, [code, html, language]);
  return html === null
    ? <pre className="pre markdown-code"><code>{code}</code></pre>
    : <pre className="pre markdown-code"><code dangerouslySetInnerHTML={{ __html: html }} /></pre>;
}

export function Markdown({ text }: { text: string }): JSX.Element {
  const blocks = useMemo(() => splitTopLevelFences(text), [text]);
  return (
    <>
      {blocks.map((block, index) => block.kind === 'fence'
        ? <CodeBlock key={`${index}:${block.code.length}:${block.code.slice(-24)}`} code={block.code} language={block.language} />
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
