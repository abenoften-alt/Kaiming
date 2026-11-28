import { useEffect, useMemo, useState } from 'react';
import type { RpcClient } from '../../api/rpc';
import type { WorkspaceApi } from '../../state/useWorkspace';
import type { V6Route } from '../routes';
import { useI18n } from '../../i18n/I18nProvider';
import type { TaskDetail } from '../../state/slot';
import { MarkdownView } from '../../files/MarkdownView';
import { baseDirOf } from '../../files/paths';
import { resolveLink } from '../../files/link-target';
import {
  activeWork,
  boardOf,
  cellPath,
  directTasks,
  flowChain,
  moduleTable,
  projectNameFrom,
  useBacklog,
  usePendingInteractions,
  useProjectText,
  useTasks,
  type BacklogItemView,
  type TaskRowSummary,
} from '../../project/project-model';

export interface V6ProjectPageProps {
  readonly rpc: RpcClient;
  readonly workspace: WorkspaceApi;
  readonly route: V6Route;
  readonly onNavigate: (next: Partial<V6Route> & Pick<V6Route, 'view'>) => void;
  readonly onOpenSession: (sessionId: string) => void;
  readonly onOpenFile: (path: string, taskId?: string) => void;
  readonly onHandOff: (text: string) => void;
  readonly notify: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

const PHASES: Record<string, string> = { clarify: '澄清', analyze: '分析', design: '设计', plan: '计划', develop: '开发', review: '审核', test: '测试', settle: '结算' };
const OPEN = new Set(['active', 'waiting', 'pausing', 'paused', 'cancelling']);

function phase(phaseKey: string): string {
  return PHASES[phaseKey] ?? phaseKey;
}

function statusLabel(status: string): string {
  if (status === 'completed') return '已完成';
  if (status === 'cancelled') return '已取消';
  if (status === 'paused' || status === 'pausing') return '已暂停';
  if (status === 'waiting') return '等你回答';
  return '进行中';
}

function kindLabel(task: TaskRowSummary): string {
  if (task.type !== 'write') return '只读';
  return task.workKind === 'design' ? '设计' : task.workKind === 'document' ? '文档' : '实施';
}

function workspaceLabel(task: TaskRowSummary): string {
  if (task.branchName !== null && task.branchName !== undefined) return task.workspaceState === 'removed' ? '残留' : `⎇ ${task.branchName}`;
  return 'main';
}

function Chain({ task }: { task: TaskRowSummary }) {
  const steps = ['plan', 'develop', 'review', task.requiresTest === false ? '' : 'test', 'settle'].filter(Boolean);
  return (
    <span className="phaseflow">
      {steps.map((step, index) => (
        <span key={step} className={task.phase === step ? 'on' : ''}>
          {phase(step)}{index < steps.length - 1 ? <span className="f3"> › </span> : null}
        </span>
      ))}
    </span>
  );
}

function BoardCard({ item, pending, onSelect }: { item: BacklogItemView; pending: boolean; onSelect: () => void }) {
  const work = activeWork(item);
  return (
    <button type="button" className="v6-card" onClick={onSelect} data-testid="v6-backlog-card">
      <div className="row">
        <span className="id">{item.id}</span>
        <span className="sp" />
        {pending && <span className="tag decide">等你</span>}
      </div>
      <span className="nm">{item.title}</span>
      <span className="v6-chain">
        {flowChain(item, pending).map((step, index) => (
          <span key={`${step.key}-${String(index)}`} className={step.state === 'done' ? 'on' : ''}>
            {step.gate === true ? '确认' : phase(step.key)}{index < flowChain(item, pending).length - 1 ? <span className="arr"> › </span> : null}
          </span>
        ))}
      </span>
      <span className="meta">
        {work !== undefined && <span>{kindLabel({ ...work, type: 'write', phase: work.phase ?? '', taskId: work.taskId, status: work.status, goal: work.goal ?? '', chiefSessionId: work.chiefSessionId ?? '', phaseMembers: [], updatedAt: '' } as TaskRowSummary)}</span>}
        {item.specRefs.length > 0 && <span className="ell">· {item.specRefs[0]}</span>}
        {(item.relatedTasks ?? []).some((task) => (task.reworkCount ?? 0) > 0) && <span className="c-dec">· 返工</span>}
      </span>
    </button>
  );
}

function TaskDetailPane({ detail, rpc, projectId, projectRealPath, onOpenSession, onOpenFile }: { detail: TaskDetail; rpc: RpcClient; projectId: string; projectRealPath: string; onOpenSession: (id: string) => void; onOpenFile: (path: string, taskId?: string) => void }) {
  const [reportId, setReportId] = useState<string | null>(null);
  const [report, setReport] = useState<{ text: string; truncated: boolean; path: string; relativePath: string | null } | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  useEffect(() => {
    if (reportId === null) return;
    let cancelled = false;
    setReport(null); setReportError(null);
    void rpc.call<{ text: string; truncated: boolean; path: string; relativePath?: string | null }>('task.report.get', { projectId, taskId: detail.task.taskId, resultId: reportId })
      .then((read) => { if (!cancelled) setReport({ text: read.text, truncated: read.truncated, path: read.path, relativePath: read.relativePath ?? null }); })
      .catch((error: unknown) => { if (!cancelled) setReportError(error instanceof Error ? error.message : String(error)); });
    return () => { cancelled = true; };
  }, [rpc, projectId, detail.task.taskId, reportId]);
  return (
    <aside className="v6-detail">
      <div className="row">
        <span className="mono b5">{detail.task.taskId}</span>
        <span className={`st ${detail.task.status === 'completed' ? 'ok' : detail.task.status === 'cancelled' ? 'bad' : 'run'}`}>{detail.task.status === 'completed' ? '已完成' : detail.task.status === 'cancelled' ? '已取消' : '进行中'}</span>
        <span className="sp" />
        <button type="button" className="btn gh sm" onClick={() => onOpenSession(detail.task.chiefSessionId ?? '')}>打开会话</button>
      </div>
      <div className="sec">
        <div className="cap">目标</div>
        <div className="t13">{detail.task.goal}</div>
      </div>
      <div className="sec">
        <div className="cap">完成情况</div>
        <div className="t13">验收 {detail.results.filter((result) => result.verdict === 'pass').length} 条有证据</div>
        <div className="t13">审核 {detail.results.some((result) => result.kind.includes('review') && result.verdict === 'pass') ? '通过' : '未通过'}</div>
        <div className="t13">测试 {detail.task.requiresTest === false ? '本 Task 不需要' : detail.results.some((result) => result.kind.includes('test') && result.verdict === 'pass') ? '通过' : '未通过'}</div>
      </div>
      {detail.scopeCheck !== undefined && (
        <div className="sec">
          <div className="cap">范围</div>
          <div className="t13">声明 {detail.scopeCheck.declared?.length ?? 0} 个路径，越界 {detail.scopeCheck.outOfScope.length}</div>
        </div>
      )}
      <div className="sec">
        <div className="cap">报告</div>
        {detail.results.length === 0 && <div className="t13 f3">还没有报告。</div>}
        {detail.results.map((result) => (
          <button type="button" className="v6-report-row" key={result.resultId} onClick={() => setReportId(result.resultId)}>
            <span className="t13 ell">{result.summary ?? result.label ?? result.resultId}</span>
            <span className="sp" />
            <span className="kind">{result.kind}</span>
          </button>
        ))}
        {reportError !== null && <div className="c-bad t12">{reportError}</div>}
        {report !== null && (
          <div className="v6-report-view">
            <div className="row">
              <button type="button" className="btn gh sm" onClick={() => { setReportId(null); setReport(null); }}>返回列表</button>
              <span className="sp" />
              {report.relativePath !== null && <button type="button" className="btn gh sm" onClick={() => onOpenFile(report.relativePath ?? '', detail.task.taskId)}>在文件里打开</button>}
            </div>
            <MarkdownView
              text={report.text}
              path={report.relativePath ?? report.path}
              truncated={report.truncated}
              resolveLink={(href) => resolveLink(href, projectRealPath, baseDirOf(report.relativePath))}
              onOpenProjectFile={(path) => onOpenFile(path, detail.task.taskId)}
              onOutside={() => undefined}
            />
          </div>
        )}
      </div>
      <div className="sec">
        <div className="cap">工作区</div>
        <button type="button" className="chip" onClick={() => onOpenFile('.', detail.task.taskId)}>
          <span className="mono t11">{detail.task.branchName ?? 'main'}</span>
        </button>
      </div>
    </aside>
  );
}

export function V6ProjectPage({ rpc, workspace, route, onNavigate, onOpenSession, onOpenFile, onHandOff, notify }: V6ProjectPageProps) {
  const { t } = useI18n();
  const projectId = workspace.projectId;
  const backlog = useBacklog(rpc, projectId);
  const tasks = useTasks(rpc, projectId);
  const pending = usePendingInteractions(rpc, projectId);
  const project = useProjectText(rpc, projectId, '.dev/PROJECT.md');
  const [title, setTitle] = useState('');
  const [filter, setFilter] = useState<'all' | 'write' | 'design' | 'document' | 'read' | 'cancelled'>('all');
  const [query, setQuery] = useState('');
  const [selectedTask, setSelectedTask] = useState<TaskRowSummary | null>(null);
  const [taskDetail, setTaskDetail] = useState<TaskDetail | null>(null);
  const [editBody, setEditBody] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [closeAction, setCloseAction] = useState<{ kind: 'done' | 'dropped' | 'reopen'; note: string } | null>(null);

  const projectName = projectNameFrom(project.text, workspace.project?.realPath.split('/').filter(Boolean).pop() ?? '');
  const board = useMemo(() => boardOf(backlog.data.items), [backlog.data.items]);
  const direct = useMemo(() => directTasks(tasks.tasks), [tasks.tasks]);
  const modules = moduleTable(project.text);
  const selectedItem = route.selected === null ? undefined : backlog.data.items.find((item) => item.id === route.selected);
  const pendingFor = (taskId: string | undefined): boolean => taskId !== undefined && pending.byTask.has(taskId);

  useEffect(() => {
    if (selectedItem === undefined) { setEditBody(''); setEditTitle(''); }
    else { setEditBody(selectedItem.body); setEditTitle(selectedItem.title); }
  }, [selectedItem?.id]);

  useEffect(() => {
    if (selectedTask === null) {
      setTaskDetail(null);
      return;
    }
    let cancelled = false;
    void rpc
      .call<{ task: TaskDetail['task']; members: TaskDetail['members']; results: TaskDetail['results']; scopeCheck?: TaskDetail['scopeCheck'] }>('task.get', {
        projectId,
        taskId: selectedTask.taskId,
      })
      .then((read) => {
        if (!cancelled) {
          setTaskDetail({
            task: read.task,
            members: read.members,
            results: read.results,
            ...(read.scopeCheck === undefined ? {} : { scopeCheck: read.scopeCheck }),
          });
        }
      })
      .catch(() => {
        if (!cancelled) setTaskDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [rpc, projectId, selectedTask?.taskId]);

  const add = async (): Promise<void> => {
    const value = title.trim();
    if (value === '') return;
    try {
      await backlog.add(value);
      setTitle('');
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const filteredTasks = tasks.tasks.filter((task) => {
    if (filter === 'cancelled' && task.status !== 'cancelled') return false;
    if (filter !== 'all' && filter !== 'cancelled' && task.type !== (filter === 'read' ? 'read' : 'write')) return false;
    if (filter === 'design' && task.workKind !== 'design') return false;
    if (filter === 'document' && task.workKind !== 'document') return false;
    if (filter === 'write' && task.workKind === 'design') return false;
    if (filter === 'cancelled' && !task.status.includes('cancel')) return false;
    if (query.trim() !== '' && !`${task.taskId} ${task.goal}`.toLowerCase().includes(query.trim().toLowerCase())) return false;
    return true;
  });

  const currentTab = route.tab ?? 'board';
  const tab = (next: 'board' | 'tasks' | 'modules') => (
    <button type="button" className={`tab${currentTab === next ? ' on' : ''}`} onClick={() => onNavigate({ view: 'project', tab: next, selected: null })}>
      {next === 'board' ? <>待办 <span className="t12 f3">{backlog.data.items.filter((item) => item.state === 'open').length}</span></> : next === 'tasks' ? <>任务 <span className="t12 f3">{tasks.tasks.filter((task) => OPEN.has(task.status)).length} 进行中 · {tasks.tasks.length}</span></> : '模块'}
    </button>
  );

  return (
    <section className="v6-page" data-testid="v6-project-page">
      <div className="v6-page-in">
        <div className="v6-page-head">
          <div>
            <h1>项目</h1>
            <div className="sub">{projectName}</div>
          </div>
          <span className="sp" />
          {backlog.data.issues.length > 0 && (
            <button type="button" className="v6-alert" onClick={() => onOpenFile('.dev/backlog.md', undefined)}>
              .dev/backlog.md 第 {backlog.data.issues[0]?.line} 行需要修复 ›
            </button>
          )}
        </div>
        <div className="v6-page-tabs">{tab('board')}{tab('tasks')}{tab('modules')}</div>

        {currentTab === 'board' && (
          <>
            <div className="v6-metric-row">
              {([
                ['想法', board.ideas.length],
                ['设计中', board.designing.length],
                ['就绪', board.ready.length],
                ['实施中', board.implementing.length],
                ['已完成', board.completed.length],
                ['等你决定', pending.all.length],
              ] as const).map(([label, count]) => (
                <div className="v6-metric" key={label}><b className={label === '实施中' && count > 0 ? 'c-run' : label === '等你决定' && count > 0 ? 'c-dec' : ''}>{count}</b><span>{label}</span></div>
              ))}
              <span className="sp" />
              <div className="fld" style={{ width: 320 }}>
                <input value={title} placeholder="记一条待办，回车保存（不开工）" onChange={(event) => setTitle(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void add(); } }} data-testid="v6-backlog-add" />
              </div>
            </div>
            {direct.length > 0 && (
              <div style={{ padding: '10px 0 14px' }}>
                <div className="cap" style={{ marginBottom: 6 }}>直接工作 · 没有关联待办</div>
                {direct.map((task) => (
                  <button type="button" key={task.taskId} className="v6-card" style={{ marginBottom: 6 }} onClick={() => { setSelectedTask(task); onNavigate({ view: 'project', tab: 'tasks' }); }}>
                    <div className="row"><span className="mono t11 f3">{task.taskId}</span><span className="t13 b5">{task.goal}</span><span className="sp" /><span className="tag">{kindLabel(task)}</span></div>
                  </button>
                ))}
              </div>
            )}
            <div className="v6-board">
              {([
                ['想法', board.ideas],
                ['设计中', board.designing],
                ['就绪', board.ready],
                ['实施中', board.implementing],
              ] as const).map(([label, cards]) => (
                <div className="v6-lane" key={label}>
                  <div className="v6-lane-h"><span>{label}</span><span className="count">{cards.length}</span><span className="rule" /><span className="t11 f3">{label === '想法' ? '无规格引用' : label === '就绪' ? '可以实施' : ''}</span></div>
                  {cards.length === 0 && <div className="v6-lane-empty">这里还没有待办</div>}
                  {cards.map((card) => (
                    <BoardCard key={card.item.id} item={card.item} pending={pendingFor(activeWork(card.item)?.taskId)} onSelect={() => onNavigate({ view: 'project', tab: 'board', selected: card.item.id })} />
                  ))}
                </div>
              ))}
            </div>
            {board.completed.length > 0 && (
              <details style={{ marginTop: 18 }}>
                <summary className="t13 f2">已完成 {board.completed.length} · 展开看来源、拆分去向和交付 Task</summary>
                <div style={{ marginTop: 8 }}>
                  {board.completed.map((item) => (
                    <button type="button" className="v6-card" style={{ marginBottom: 6 }} key={item.id} onClick={() => onNavigate({ view: 'project', tab: 'board', selected: item.id })}>
                      <div className="row"><span className="mono t11 f3">{item.id}</span><span className="t13 b5">{item.title}</span><span className="sp" /><span className="tag">{item.state === 'done' ? '已完成' : '已取消'}</span></div>
                    </button>
                  ))}
                </div>
              </details>
            )}
            {selectedItem !== undefined && (
              <aside className="v6-detail v6-backlog-drawer">
                <div className="row"><span className="mono b5">{selectedItem.id}</span><span className="st run">待办</span><span className="sp" /><button type="button" className="btn gh ic sm" onClick={() => onNavigate({ view: 'project', tab: 'board', selected: null })}>×</button></div>
                <div className="sec"><div className="cap">标题</div><input className="fld" style={{ width: '100%' }} value={editTitle} onChange={(event) => setEditTitle(event.target.value)} /></div>
                <div className="sec"><div className="cap">正文 · 可直接编辑</div><textarea className="fld" style={{ height: 120, padding: 10 }} value={editBody} onChange={(event) => setEditBody(event.target.value)} /></div>
                <div className="sec"><div className="cap">来源</div><div className="t13 f2">{selectedItem.source ?? selectedItem.createdBy ?? '主管记录'} · {selectedItem.updatedAt ? new Date(selectedItem.updatedAt).toLocaleDateString('zh-CN') : ''}</div></div>
                <div className="sec"><div className="cap">规格</div>{selectedItem.specRefs.length === 0 ? <div className="t13 f3">未引用规格</div> : selectedItem.specRefs.map((ref) => <button type="button" key={ref} className="lnk t13" style={{ display: 'block' }} onClick={() => onOpenFile(ref.split('#')[0] ?? ref)}>{ref}</button>)}</div>
                <div className="sec"><div className="cap">交付 Task</div>{selectedItem.openTasks.length === 0 ? <div className="t13 f3">还没有 Task</div> : selectedItem.openTasks.map((task) => <button type="button" key={task.taskId} className="v6-report-row" onClick={() => onOpenSession(task.chiefSessionId ?? '')}><span className="mono">{task.taskId}</span><span className="ell">{task.goal}</span></button>)}</div>
                <div className="sec v6-inbox-actions">
                  <button type="button" className="btn sm" onClick={() => onHandOff(`实施 ${selectedItem.id}`)}>实施</button>
                  <button type="button" className="btn sm" onClick={() => onHandOff(`讨论 ${selectedItem.id}：`)}>讨论</button>
                  <span className="sp" />
                  {selectedItem.state === 'open' ? (
                    <>
                      <button type="button" className="btn gh sm" onClick={() => { setSaving(true); void backlog.update(selectedItem.id, selectedItem.digest, { title: editTitle.trim() === '' ? undefined : editTitle.trim(), body: editBody }).then(() => notify('待办已保存', 'success')).catch((error: unknown) => notify(error instanceof Error ? error.message : String(error), 'error')).finally(() => setSaving(false)); }} disabled={saving}>{saving ? '保存中…' : '保存'}</button>
                      <button type="button" className="btn gh sm" onClick={() => setCloseAction({ kind: 'done', note: '' })}>完成…</button>
                      <button type="button" className="btn gh sm" onClick={() => setCloseAction({ kind: 'dropped', note: '' })}>放弃…</button>
                    </>
                  ) : (
                    <button type="button" className="btn gh sm" onClick={() => setCloseAction({ kind: 'reopen', note: '' })}>重开…</button>
                  )}
                </div>
              </aside>
            )}
          </>
        )}

        {currentTab === 'tasks' && (
          <div className="v6-project-split">
            <div>
              <div className="v6-filterbar">
                {([['all', '全部'], ['write', '实施'], ['design', '设计'], ['document', '文档'], ['read', '只读'], ['cancelled', '已取消']] as const).map(([key, label]) => (
                  <button type="button" key={key} className={`chip${filter === key ? ' on' : ''}`} onClick={() => setFilter(key)}>{label}</button>
                ))}
                <div className="fld"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="标题、编号、待办" /></div>
              </div>
              <table className="v6-task-table">
                <thead><tr><th className="th" /><th className="th">编号</th><th className="th">目标</th><th className="th">类型</th><th className="th">阶段</th><th className="th">工作区</th><th className="th">耗时</th><th className="th">时间</th></tr></thead>
                <tbody>
                  {filteredTasks.length === 0 && <tr><td className="td" colSpan={8}>没有匹配的 Task</td></tr>}
                  {filteredTasks.map((task) => (
                    <tr key={task.taskId} onClick={() => setSelectedTask(task)} style={{ cursor: 'pointer', background: selectedTask?.taskId === task.taskId ? 'var(--sel)' : undefined }} data-testid="v6-task-row">
                      <td className="td"><span className={`v6-status-dot ${OPEN.has(task.status) ? 'run' : task.status === 'completed' ? 'ok' : 'bad'}`} /></td>
                      <td className="td mono">{task.taskId}</td>
                      <td className="td b5">{task.goal}</td>
                      <td className="td t12 f2">{kindLabel(task)}</td>
                      <td className="td"><Chain task={task} /></td>
                      <td className="td mono t12">{workspaceLabel(task)}</td>
                      <td className="td mono t12">{task.createdAt === undefined ? '—' : Math.max(0, Math.round((new Date(task.updatedAt).getTime() - new Date(task.createdAt).getTime()) / 1000 / 60)) + ' 分'}</td>
                      <td className="td t12 f2">{new Date(task.createdAt ?? task.updatedAt).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {tasks.hasMoreTasks && <button type="button" className="btn gh sm" style={{ marginTop: 10 }} onClick={() => void tasks.loadMoreTasks()}>加载更多 Task</button>}
            </div>
            {taskDetail !== null && <TaskDetailPane detail={taskDetail} rpc={rpc} projectId={projectId} projectRealPath={workspace.project?.realPath ?? ''} onOpenSession={onOpenSession} onOpenFile={onOpenFile} />}
          </div>
        )}

        {currentTab === 'modules' && (
          <div>
            {modules === null ? <div className="v6-lane-empty">PROJECT.md 没有模块表。</div> : (
              <table className="v6-task-table">
                <thead><tr>{modules.headers.map((header) => <th className="th" key={header}>{header}</th>)}</tr></thead>
                <tbody>{modules.rows.map((row, index) => <tr key={index}>{row.cells.map((cell, cellIndex) => { const target = cellPath(cell); return <td className="td" key={cellIndex}>{target === undefined ? cell : <button type="button" className="lnk" onClick={() => onOpenFile(target)}>{cell.replace(/^`|`$/g, '')}</button>}</td>; })}</tr>)}</tbody>
              </table>
            )}
            <button type="button" className="btn gh sm" style={{ marginTop: 12 }} onClick={() => onOpenFile('.dev/PROJECT.md')}>查看 PROJECT.md</button>
          </div>
        )}

        {backlog.error !== null && <div className="v6-alert">{backlog.error}</div>}
      </div>
      {closeAction !== null && selectedItem !== undefined && (
        <div className="v6-modal-scrim" role="presentation" onClick={() => setCloseAction(null)}>
          <div className="v6-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="row"><h2 style={{ flex: 1 }}>{closeAction.kind === 'reopen' ? '重开' : closeAction.kind === 'done' ? '完成' : '放弃'} {selectedItem.id}</h2><button type="button" className="btn gh ic sm" onClick={() => setCloseAction(null)}>×</button></div>
            <div className="note">{closeAction.kind === 'reopen' ? '重开说明会写回待办文件。' : '完成/放弃说明会写回待办文件，作为结算依据。'}</div>
            <input className="fld" autoFocus value={closeAction.note} placeholder="写一句说明" onChange={(event) => setCloseAction({ ...closeAction, note: event.target.value })} />
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setCloseAction(null)}>取消</button>
              <button type="button" className="btn pri" disabled={closeAction.note.trim() === ''} onClick={() => {
                const target = closeAction;
                const done = (): void => { setCloseAction(null); notify(target.kind === 'reopen' ? '待办已重开' : target.kind === 'done' ? '待办已完成' : '待办已放弃', 'success'); onNavigate({ view: 'project', tab: 'board', selected: null }); };
                if (target.kind === 'reopen') void backlog.reopen(selectedItem.id, selectedItem.digest, target.note.trim()).then(done).catch((error: unknown) => notify(error instanceof Error ? error.message : String(error), 'error'));
                else void backlog.close(selectedItem.id, target.kind, target.note.trim()).then(done).catch((error: unknown) => notify(error instanceof Error ? error.message : String(error), 'error'));
              }}>{closeAction.kind === 'reopen' ? '重开' : '确认'}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
