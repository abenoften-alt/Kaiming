import type { JSX } from 'react';
import type { SessionActivity } from '../data/stream';
import { StateGlyph } from '../design/Icon';

/**
 * One line for the whole turn, not only the gaps between messages. The old transcript hid it while
 * an assistant message was streaming, which is exactly when work is happening.
 */
export function WorkingLine({ busy, subject = 'chief' }: { readonly busy: SessionActivity; readonly subject?: 'chief' | 'member' }): JSX.Element | null {
  if (busy === 'idle') return null;
  const stopping = busy === 'stopping';
  const queued = busy === 'queued';
  return (
    <div
      className={`working${stopping ? ' still' : ''}`}
      role="status"
      aria-live="polite"
      data-testid={subject === 'member' ? 'v6-member-working' : 'v6-chief-working'}
    >
      {queued ? (
        <StateGlyph kind="wait" size={12} />
      ) : (
        <span className={`dots${stopping ? ' still' : ''}`} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      )}
      <span className="b5">
        {queued ? '已排队' : stopping ? '正在停止' : subject === 'member' ? '成员运行中' : '主管运行中'}
      </span>
      <span className="working-hint">
        {queued ? '等待当前输入结束' : stopping ? '等当前输入停稳' : '等待模型或成员'}
      </span>
    </div>
  );
}
