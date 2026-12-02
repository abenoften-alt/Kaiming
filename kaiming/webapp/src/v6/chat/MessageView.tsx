import type { JSX } from 'react';
import type { ContentBlock } from '../data/slot';
import { Markdown } from './Markdown';
import { ThinkingBlock } from './ThinkingBlock';
import { useI18n, type Translate } from '../i18n/I18nProvider';

export function MessageView({ role, content, streaming, onLink }: { role: string; content: readonly ContentBlock[]; streaming: boolean; onLink?: (href: string) => boolean }): JSX.Element {
  const { t } = useI18n();
  if (role === 'user') {
    return (
      <div className="u">
        {content.map((block, index) => renderBlock(block, `u-${index}`, true, false, onLink, t))}
      </div>
    );
  }
  return (
    <div className="msg-body">
      {content.map((block, index) => renderBlock(block, `a-${index}`, false, streaming && index === content.length - 1, onLink, t))}
      {streaming && <span className="caret" />}
    </div>
  );
}

function renderBlock(block: ContentBlock, key: string, user: boolean, live: boolean, onLink: ((href: string) => boolean) | undefined, t: Translate): JSX.Element | null {
  if (block.type === 'text') {
    if (block.text.trim() === '') return null;
    return <Markdown key={key} text={block.text} onLink={onLink} />;
  }
  if (block.type === 'thinking') {
    return <ThinkingBlock key={key} text={block.thinking} live={live} />;
  }
  if (block.type === 'image') {
    return (
      <a key={key} href={block.src} target="_blank" rel="noreferrer">
        <img src={block.src} alt={block.alt ?? t('chat.attachmentImage')} className="msg-image" />
      </a>
    );
  }
  if (block.type === 'document') {
    return (
      <div key={key} className="card msg-doc">
        <div className="row">
          <span className="t13 b5 ell sp">{block.name}</span>
          <a className="t12 f2" style={{ textDecoration: 'underline' }} href={block.src} target="_blank" rel="noreferrer">{t('chat.open')}</a>
        </div>
        <div className="t12 f3">{block.mimeType}{block.text !== undefined && block.text !== '' ? t('chat.docExtracted', { count: block.text.length.toLocaleString() }) : ''}</div>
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
