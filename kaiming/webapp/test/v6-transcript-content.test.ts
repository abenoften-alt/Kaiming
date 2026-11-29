import { describe, expect, it } from 'vitest';
import { compactText, contentBlocks } from '../src/v6/transcript-content';

const START = '\u2063kaiming-document ';
const END = '\u2063/kaiming-document';

function doc(id: string, name: string, text: string): string {
  return `${START}${JSON.stringify({ id, name, mimeType: 'application/pdf' })}\n${text}\n${END}`;
}

describe('v6 transcript content', () => {
  it('parses every document marker in one text block', () => {
    const blocks = contentBlocks([{ type: 'text', text: `先看这两份\n\n${doc('d-1', 'one.pdf', 'first body')}\n\n${doc('d-2', 'two.pdf', 'second body')}\n\n结论如下。` }]);
    const documents = blocks.filter((block) => block.type === 'document');
    expect(documents).toHaveLength(2);
    expect(documents[0]).toMatchObject({ id: 'd-1', name: 'one.pdf', text: 'first body' });
    expect(documents[1]).toMatchObject({ id: 'd-2', name: 'two.pdf', text: 'second body' });
    expect(blocks.some((block) => block.type === 'text' && block.text === '先看这两份')).toBe(true);
    expect(blocks.some((block) => block.type === 'text' && block.text === '结论如下。')).toBe(true);
    expect(JSON.stringify(blocks)).not.toContain('kaiming-document');
  });

  it('keeps malformed document markers visible as document cards without losing text', () => {
    const blocks = contentBlocks([{ type: 'text', text: `${START}not-json\nbody\n${END}tail` }]);
    expect(blocks[0]?.type).toBe('document');
    expect(blocks[0]?.name).toBe('document');
    expect(blocks[0]?.text).toBe('body');
    expect(blocks[1]?.type).toBe('text');
    expect(blocks[1]?.text).toBe('tail');
  });

  it('summarizes images, documents and tool calls without raw document markers', () => {
    const compact = compactText([
      { type: 'text', text: 'hello' },
      { type: 'image', id: 'img-1', mimeType: 'image/png' },
      { type: 'text', text: doc('d-1', 'spec.pdf', 'body') },
      { type: 'toolCall', name: 'read', arguments: { path: 'a.ts' } },
    ]);
    expect(compact).toBe('hello [图片] [spec.pdf] read {"path":"a.ts"}');
  });
});
