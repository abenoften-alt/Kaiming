export type ContentBlock = { type: string; [key: string]: unknown };

const DOCUMENT_START = '\u2063kaiming-document ';
const DOCUMENT_END = '\u2063/kaiming-document';

/** Normalize Pi content into typed blocks; document markers become real cards. */
export function contentBlocks(content: unknown): ContentBlock[] {
  if (content === null || content === undefined || content === '') return [];
  if (typeof content === 'string') return expandDocuments([{ type: 'text', text: content }]);
  if (Array.isArray(content)) {
    return content.flatMap((item): ContentBlock[] => {
      if (typeof item === 'string') return [{ type: 'text', text: item }];
      if (typeof item !== 'object' || item === null || typeof (item as ContentBlock).type !== 'string') return [];
      const block = item as ContentBlock;
      if (block.type === 'text') return expandDocuments([block]);
      return [block];
    });
  }
  return expandDocuments([{ type: 'text', text: String(content) }]);
}

function expandDocuments(blocks: readonly ContentBlock[]): ContentBlock[] {
  const out: ContentBlock[] = [];
  for (const block of blocks) {
    const text = typeof block.text === 'string' ? block.text : '';
    if (block.type !== 'text' || !text.includes(DOCUMENT_START)) {
      out.push(block);
      continue;
    }
    let cursor = 0;
    for (;;) {
      const marker = text.indexOf(DOCUMENT_START, cursor);
      if (marker < 0) {
        const rest = text.slice(cursor);
        if (rest.trim() !== '') out.push({ type: 'text', text: rest.trim() });
        break;
      }
      if (marker > cursor && text.slice(cursor, marker).trim() !== '') {
        out.push({ type: 'text', text: text.slice(cursor, marker).trim() });
      }
      const rest = text.slice(marker + DOCUMENT_START.length);
      const end = rest.indexOf(DOCUMENT_END);
      const body = end < 0 ? rest : rest.slice(0, end);
      const newline = body.indexOf('\n');
      const metaLine = newline < 0 ? body : body.slice(0, newline);
      const extracted = newline < 0 ? '' : body.slice(newline + 1);
      let meta: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(metaLine) as unknown;
        if (typeof parsed === 'object' && parsed !== null) meta = parsed as Record<string, unknown>;
      } catch {
        meta = {};
      }
      out.push({
        type: 'document',
        id: typeof meta.id === 'string' ? meta.id : '',
        name: typeof meta.name === 'string' ? meta.name : 'document',
        mimeType: typeof meta.mimeType === 'string' ? meta.mimeType : '',
        text: extracted.trim(),
      });
      if (end < 0) break;
      cursor = marker + DOCUMENT_START.length + end + DOCUMENT_END.length;
    }
  }
  return out;
}

/** One-line summary for compact rows and derived titles. */
export function compactText(content: unknown): string {
  return contentBlocks(content).map((block) => {
    if (block.type === 'text' || block.type === 'thinking') {
      const value = block.type === 'text' ? block.text : block.thinking;
      return typeof value === 'string' ? value : '';
    }
    if (block.type === 'image') return '[图片]';
    if (block.type === 'document') return `[${typeof block.name === 'string' ? block.name : 'document'}]`;
    if (block.type === 'toolCall' || block.type === 'tool_use') return `${typeof block.name === 'string' ? block.name : 'tool'} ${JSON.stringify(block.arguments ?? block.input ?? {})}`;
    return '';
  }).filter((value) => value !== '').join(' ');
}
