import type { JSX } from 'react';
import { Markdown } from './Markdown';

/**
 * A question's explanatory message. It is model text, so it uses the same Markdown renderer as the
 * transcript; the wrapper bounds its height so a long design comparison cannot push the composer
 * or the Inbox options off screen.
 */
export function QuestionMessage({ text, className, onLink }: { readonly text: string; readonly className?: string; readonly onLink?: (href: string) => boolean }): JSX.Element {
  return (
    <div className={`question-message${className === undefined ? '' : ` ${className}`}`} data-testid="question-message">
      <Markdown text={text} onLink={onLink} />
    </div>
  );
}
