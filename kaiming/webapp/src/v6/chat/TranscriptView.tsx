import type { JSX } from 'react';
import type { ContentBlock } from '../data/slot';
import type { ToolGroup, ChatRow } from './transcript';
import { parseArgs } from './transcript-model';
import { StateGlyph, Icon } from '../design/Icon';
import { MessageView } from './MessageView';
import { QuestionMessage } from './QuestionMessage';
import type { QueuedInput } from '../data/slot';
import { useI18n, type Translate } from '../i18n/I18nProvider';

export interface TranscriptViewProps {
  readonly rows: readonly ChatRow[];
  readonly queued: readonly QueuedInput[];
  readonly pendingEcho: { readonly inputId: string; readonly content: readonly ContentBlock[] } | null;
  readonly onCancelQueued: (inputId: string) => void;
  readonly onOpenTask: (taskId: string) => void;
  readonly onLink?: (href: string) => boolean;
}

export function TranscriptView({ rows, queued, pendingEcho, onCancelQueued, onOpenTask, onLink }: TranscriptViewProps): JSX.Element {
  const { t } = useI18n();
  return (
    <>
      {rows.map((row) => {
        if (row.kind === 'message') {
          return (
            <div key={row.key} className={row.message.role === 'user' ? 'message user' : 'message'}>
              <MessageView role={row.message.role} content={row.content} streaming={row.message.streaming === true} onLink={onLink} />
            </div>
          );
        }
        if (row.kind === 'task-event') {
          return <TaskEventRow key={row.key} event={row} onOpenTask={onOpenTask} />;
        }
        return <ToolActivityRow key={row.key} activity={row} onLink={onLink} />;
      })}
      {pendingEcho !== null && (
        <div className="message user">
          <MessageView role="user" content={pendingEcho.content} streaming={false} onLink={onLink} />
        </div>
      )}
      {queued.map((input) => (
        <div key={input.inputId} className="tl" data-testid="v6-queued-input">
          <StateGlyph kind="wait" />
          <span className="mono b5">{t('chat.queued.badge')}</span>
          <span className="ell sp">{input.text === '' ? t('chat.queued.attachments', { images: input.imageCount, documents: input.documentCount }) : input.text}</span>
          <button type="button" className="btn gh ic sm" aria-label={t('chat.queued.cancel')} title={t('chat.queued.cancel')} onClick={() => onCancelQueued(input.inputId)}>
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
    </>
  );
}

function TaskEventRow({ event, onOpenTask }: { event: Extract<ChatRow, { kind: 'task-event' }>; onOpenTask: (taskId: string) => void }): JSX.Element {
  const { t } = useI18n();
  return (
    <div className={`tl${event.state === 'run' ? ' run' : ''}`} data-testid="v6-task-event">
      <span className={event.state === 'run' ? 'state-live' : undefined}><StateGlyph kind={event.state} /></span>
      <span className="mono b5">{event.title}</span>
      <span className="mono f2 sp ell">{event.summary}</span>
      {event.taskId !== null && event.op === 'create' && (
        <button type="button" className="t12 f2" style={{ border: 0, background: 'transparent', textDecoration: 'underline', padding: 0 }} onClick={() => { if (event.taskId !== null) onOpenTask(event.taskId); }}>{t('task.event.viewPlan')}</button>
      )}
      {event.duration !== null && <span className="mono t11 f3">{event.duration}</span>}
      <Icon name="chevron" size={12} />
    </div>
  );
}

function ToolActivityRow({ activity, onLink }: { activity: Extract<ChatRow, { kind: 'tool-activity' }>; onLink?: (href: string) => boolean }): JSX.Element {
  const { t } = useI18n();
  return (
    <details className="activity" data-testid="v6-tool-activity">
      <summary className={`tl${activity.running ? ' run' : ''}`}>
        <span className={activity.running ? 'state-live' : undefined}><StateGlyph kind={activity.failed ? 'block' : activity.running ? 'run' : 'done'} /></span>
        <span className="mono b5">{t('chat.activity.calls', { count: activity.callCount })}</span>
        <span className="mono f2 sp ell">{activity.summary}</span>
        <Icon name="chevron" size={12} />
        {activity.duration !== null && <span className="mono t11 f3">{activity.duration}</span>}
      </summary>
      <div className="activity-body">
        {activity.groups.map((group) => <ToolGroupDetail key={group.key} group={group} onLink={onLink} />)}
      </div>
    </details>
  );
}

function textResult(group: ToolGroup, t: Translate): string {
  return group.result === null
    ? ''
    : group.result.content.map((block) => (block.type === 'text' ? block.text : block.type === 'image' ? t('chat.tool.imagePlaceholder') : '')).join('');
}

function questionArgs(group: ToolGroup): Record<string, unknown> | null {
  const raw: unknown = group.callBlock?.arguments;
  if (typeof raw === 'string') return parseArgs(raw);
  if (typeof raw === 'object' && raw !== null) return raw as Record<string, unknown>;
  return null;
}

function QuestionToolDetail({ group, args, onLink }: { readonly group: ToolGroup; readonly args: Record<string, unknown>; readonly onLink?: (href: string) => boolean }): JSX.Element {
  const { t } = useI18n();
  const title = typeof args['title'] === 'string' && args['title'] !== '' ? args['title'] : 'question';
  const message = typeof args['message'] === 'string' ? args['message'] : '';
  const options = Array.isArray(args['options'])
    ? args['options'].filter((item): item is string => typeof item === 'string')
    : [];
  const resultText = textResult(group, t);
  return (
    <details className="tool-detail" data-testid="v6-question-tool">
      <summary className="row t12 f2" style={{ gap: 6 }}>
        <StateGlyph kind={group.result === null ? 'run' : group.result.isError === true ? 'block' : 'done'} size={12} />
        <span className="mono b5">question</span>
        <span className="ell sp">{title}</span>
      </summary>
      {message !== '' && <QuestionMessage text={message} onLink={onLink} />}
      {options.length > 0 && (
        <div className="question-tool-options">
          {options.map((option, index) => <span key={`${String(index)}:${option}`}>{option}</span>)}
        </div>
      )}
      {resultText !== '' && <pre className="pre tool-raw">{resultText.slice(0, 4000)}</pre>}
    </details>
  );
}

function ToolGroupDetail({ group, onLink }: { group: ToolGroup; onLink?: (href: string) => boolean }): JSX.Element {
  const { t } = useI18n();
  const name = group.callBlock?.name ?? group.result?.toolName ?? 'tool';
  if (name === 'question') {
    const args = questionArgs(group);
    if (args !== null) return <QuestionToolDetail group={group} args={args} onLink={onLink} />;
  }
  const callText = group.callBlock?.arguments ?? '';
  const resultText = textResult(group, t);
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
