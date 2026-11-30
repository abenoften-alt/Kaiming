import { describe, expect, it } from 'vitest';
import { renderMarkdown, splitTopLevelFences } from '../src/v6/chat/Markdown';
import { highlightToHtml } from '../src/v6/chat/highlight';

describe('v6 markdown', () => {
  it('splits fenced code from prose and keeps an unclosed fence growing', () => {
    expect(splitTopLevelFences('前文\n```ts\nconst a = 1;\n```\n后文')).toEqual([
      { kind: 'text', text: '前文' },
      { kind: 'fence', code: 'const a = 1;', language: 'ts' },
      { kind: 'text', text: '\n后文' },
    ]);
    expect(splitTopLevelFences('```ts\nconst a = 1;')).toEqual([
      { kind: 'fence', code: 'const a = 1;', language: 'ts' },
    ]);
  });

  it('renders markdown into safe html', () => {
    const html = renderMarkdown('hello <script>alert(1)</script>');
    expect(html).toContain('hello &lt;script&gt;');
    expect(html).not.toContain('<script>');
  });

  it('highlights known languages and keeps unknown ones plain', () => {
    expect(highlightToHtml('const a = 1;', 'ts')).toContain('<span class="hljs-keyword">const</span>');
    expect(highlightToHtml('const a = 1;', 'unknown')).toBe('');
  });
});
