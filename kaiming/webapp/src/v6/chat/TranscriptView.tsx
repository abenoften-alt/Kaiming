import type { JSX } from 'react';
import type { ContentBlock } from '../data/slot';
import type { ToolGroup, ChatRow } from './transcript';
import { StateGlyph, Icon } from '../design/Icon';
import { MessageView } from './MessageView';
import type { QueuedInput } from '../data/slot';

export interface TranscriptViewProps {
  readonly rows: readonly ChatRow[];
  readonly queued: readonly QueuedInput[];
  readonly pendingEcho: { readonly inputId: string; readonly content: readonly ContentBlock[] } | null;
  readonly busy: 'idle' | 'queued' | 'processing' | 'stopping';
  readonly onCancelQueued: (inputId: string) => void;
  readonly onOpenTask: (taskId: string) => void;
}

export function TranscriptView({ rows, queued, pendingEcho, busy, onCancelQueued, onOpenTask }: TranscriptViewProps): JSX.Element {
  return (
    <>
      {rows.map((row) => {
        if (row.kind === 'message') {
          return (
            <div key={row.key} className={row.message.role === 'user' ? 'message user' : 'message'}>
              <MessageView role={row.message.role} content={row.content} streaming={row.message.streaming === true} />
            </div>
          );
        }
        if (row.kind === 'task-event') {
          return <TaskEventRow key={row.key} event={row} onOpenTask={onOpenTask} />;
        }
        return <ToolActivityRow key={row.key} activity={row} />;
      })}
      {pendingEcho !== null && (
        <div className="message user">
          <MessageView role="user" content={pendingEcho.content} streaming={false} />
        </div>
      )}
      {queued.map((input) => (
        <div key={input.inputId} className="tl" data-testid="v6-queued-input">
          <StateGlyph kind="wait" />
          <span className="mono b5">排队</span>
          <span className="ell sp">{input.text === '' ? `${input.imageCount} 张图片 · ${input.documentCount} 个文档` : input.text}</span>
          <button type="button" className="btn gh ic sm" aria-label="撤回排队消息" title="撤回排队消息" onClick={() => onCancelQueued(input.inputId)}>
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
      {busy === 'processing' || busy === 'stopping' ? (
        <div className="row t13 f2" style={{ padding: '4px 0' }}>
          <StateGlyph kind={busy === 'stopping' ? 'paused' : 'run'} />
          <span>主管在等待模型或成员。关闭页面不会停止工作。</span>
        </div>
      ) : null}
    </>
  );
}

function TaskEventRow({ event, onOpenTask }: { event: Extract<ChatRow, { kind: 'task-event' }>; onOpenTask: (taskId: string) => void }): JSX.Element {
  return (
    <div className="tl" data-testid="v6-task-event">
      <StateGlyph kind={event.state} />
      <span className="mono b5">{event.title}</span>
      <span className="mono f2 sp ell">{event.summary}</span>
      {event.taskId !== null && event.title === 'Task 已建立' && (
        <button type="button" className="t12 f2" style={{ border: 0, background: 'transparent', textDecoration: 'underline', padding: 0 }} onClick={() => { if (event.taskId !== null) onOpenTask(event.taskId); }}>看 Plan</button>
      )}
      {event.duration !== null && <span className="mono t11 f3">{event.duration}</span>}
      <Icon name="chevron" size={12} />
    </div>
  );
}

function ToolActivityRow({ activity }: { activity: Extract<ChatRow, { kind: 'tool-activity' }> }): JSX.Element {
  return (
    <details className="activity" data-testid="v6-tool-activity">
      <summary className="tl">
        <StateGlyph kind={activity.failed ? 'block' : activity.running ? 'run' : 'done'} />
        <span className="mono b5">{activity.callCount} 次工具调用</span>
        <span className="mono f2 sp ell">{activity.summary}</span>
        <Icon name="chevron" size={12} />
        {activity.duration !== null && <span className="mono t11 f3">{activity.duration}</span>}
      </summary>
      <div className="activity-body">
        {activity.groups.map((group) => <ToolGroupDetail key={group.key} group={group} />)}
      </div>
    </details>
  );
}

function ToolGroupDetail({ group }: { group: ToolGroup }): JSX.Element {
  const name = group.callBlock?.name ?? group.result?.toolName ?? 'tool';
  const callText = group.callBlock?.arguments ?? '';
  const resultText = group.result === null ? '' : group.result.content.map((block) => (block.type === 'text' ? block.text : block.type === 'image' ? '[图片]' : '')).join('');
  const summary = callText !== '' ? callText.replace(/\s+/g, ' ').slice(0, 120) : resultText.replace(/\s+/g, ' ').slice(0, 120);
  return (
    <details className="tool-detail">
      <summary className="row t12 f2" style={{ gap: 6 }}>
        <StateGlyph kind={group.result === null ? 'run' : group.result.isError === true ? 'block' : 'done'} size={12} />
        <span className="mono b5">{name}</span>
        <span className="mono ell sp">{summary}</span>
      </summary>
      {callText !== '' && <pre className="pre tool-raw">{callText}</pre>}
      {resultText !== '' && <pre className="pre tool-raw">{resultText.slice(0, 4000)}</pre>}
    </details>
  );
}
