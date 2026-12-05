import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { QuestionMessage } from '../src/v6/chat/QuestionMessage';

describe('question message', () => {
  it('renders a multi-line recommendation as Markdown inside the bounded container', () => {
    const html = renderToStaticMarkup(
      <QuestionMessage text={'**推荐 A**\n\n- 方案 A：逐分支合并\n- 方案 B：队列合并'} className="t13 f2" />,
    );
    expect(html).toContain('class="question-message t13 f2"');
    expect(html).toContain('<strong>推荐 A</strong>');
    expect(html.match(/<li>/g)).toHaveLength(2);
    expect(html).not.toContain('**推荐 A**');
    expect(html).toContain('data-testid="question-message"');
  });
});
