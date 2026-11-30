import type { JSX } from 'react';
import type { ContentBlock } from '../data/slot';
import { Markdown } from './Markdown';

export function MessageView({ role, content, streaming }: { role: string; content: readonly ContentBlock[]; streaming: boolean }): JSX.Element {
  if (role === 'user') {
    return (
      <div className="u">
        {content.map((block, index) => renderBlock(block, `u-${index}`, true))}
      </div>
    );
  }
  return (
    <div className="msg-body" style={{ maxWidth: 720 }}>
      {content.map((block, index) => renderBlock(block, `a-${index}`, false))}
      {streaming && <span className="caret" />}
    </div>
  );
}

function renderBlock(block: ContentBlock, key: string, user: boolean): JSX.Element | null {
  if (block.type === 'text') {
    if (block.text.trim() === '') return null;
    return <Markdown key={key} text={block.text} />;
  }
  if (block.type === 'thinking') {
    return (
      <details key={key} className="thinking-row">
        <summary>
          <span className="mono">思考</span>
          <span className="sp" />
          <span className="t12 f3">{block.thinking.length} 字</span>
        </summary>
        <div className="thinking-body">{block.thinking}</div>
      </details>
    );
  }
  if (block.type === 'image') {
    return (
      <a key={key} href={block.src} target="_blank" rel="noreferrer">
        <img src={block.src} alt={block.alt ?? '附件图片'} className="msg-image" />
      </a>
    );
  }
  if (block.type === 'document') {
    return (
      <div key={key} className="card msg-doc">
        <div className="row">
          <span className="t13 b5 ell sp">{block.name}</span>
          <a className="t12 f2" style={{ textDecoration: 'underline' }} href={block.src} target="_blank" rel="noreferrer">打开</a>
        </div>
        <div className="t12 f3">{block.mimeType}{block.text !== undefined && block.text !== '' ? ` · 提取 ${block.text.length.toLocaleString()} 字` : ''}</div>
        {block.text !== undefined && block.text !== '' && <pre className="pre msg-doc-text">{block.text}</pre>}
      </div>
    );
  }
  if (block.type === 'toolCall') {
    return (
      <div key={key} className="tl">
        <span className="mono b5">{block.name ?? 'tool'}</span>
        <span className="mono f2 sp ell">{typeof block.arguments === 'string' ? block.arguments.replace(/\s+/g, ' ').slice(0, 100) : ''}</span>
      </div>
    );
  }
  return null;
}
