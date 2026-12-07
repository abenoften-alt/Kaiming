import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { TaskDetail } from '../src/v6/data/slot';
import { I18nProvider } from '../src/v6/i18n/I18nProvider';
import { ThinkingBlock } from '../src/v6/chat/ThinkingBlock';
import { WorkingLine } from '../src/v6/chat/WorkingLine';
import { TaskStrip } from '../src/v6/chat/TaskStrip';
import { TaskLive } from '../src/v6/chat/TaskLive';
import { TaskLedger } from '../src/v6/chat/TaskLedger';
import { WorktreeBadge } from '../src/v6/chat/WorktreeBadge';

function render(node: ReactNode, locale: 'en' | 'zh-CN' = 'zh-CN'): string {
  return renderToStaticMarkup(
    <I18nProvider locale={locale} onLocale={() => undefined}>
      <div className="v6"><div className="km">{node}</div></div>
    </I18nProvider>,
  );
}

function detail(overrides: { status?: string; phase?: string; members?: TaskDetail['members']; results?: TaskDetail['results'] } = {}): TaskDetail {
  const now = Date.now();
  return {
    task: {
      taskId: 't-live',
      type: 'write',
      phase: overrides.phase ?? 'develop',
      status: overrides.status ?? 'active',
      revision: 1,
      goal: '实现 Chat 流体验，确保运行中的阶段、成员和终态都可见',
      scope: 'kaiming/webapp/src/v6/chat',
      nextStep: null,
      createdAt: new Date(now - 65_000).toISOString(),
      updatedAt: new Date(now).toISOString(),
      requiresTest: true,
    },
    members: overrides.members ?? [
      {
        sessionId: 's-develop',
        roleId: 'developer',
        phase: 'develop',
        label: '实现 Chat 流',
        expectedKind: 'code',
        currentInputId: 'i1',
        activity: 'processing',
        lastInputStatus: null,
        executionStartedAt: new Date(now - 12_000).toISOString(),
        executionEndedAt: null,
      },
    ],
    results: overrides.results ?? [],
  };
}

describe('v6 chat live surfaces', () => {
  it('keeps a live thinking block to one line and collapses a finished one to its count', () => {
    const live = render(<ThinkingBlock text="我在检查当前的 Task 阶段和成员状态" live />);
    expect(live).toContain('class="think live"');
    expect(live).toContain('思考中');
    expect(live).toContain('我在检查当前的 Task 阶段和成员状态');
    expect(live).not.toContain('thinking-row');

    const done = render(<ThinkingBlock text="先确认状态" live={false} />);
    expect(done).toContain('思考 · 5 字');
    expect(done).not.toContain('think live');

    const english = render(<ThinkingBlock text="先确认状态" live={false} />, 'en');
    expect(english).toContain('Thinking · 5 chars');
    expect(english).not.toContain('思考');
  });

  it('shows three animated dots for the whole running turn and a still line while stopping', () => {
    expect(render(<WorkingLine busy="idle" />)).not.toContain('v6-chief-working');
    const running = render(<WorkingLine busy="processing" />);
    expect(running).toContain('data-testid="v6-chief-working"');
    expect(running).toContain('主管运行中');
    expect(running.match(/<i><\/i>/g)).toHaveLength(3);
    const stopping = render(<WorkingLine busy="stopping" />);
    expect(stopping).toContain('dots still');
    expect(stopping).toContain('正在停止');
  });

  it('draws an active Task strip with the current phase and a terminal strip disappears', () => {
    const active = render(
      <TaskStrip detail={detail()} pendingQuestions={0} onOpen={() => undefined} onPause={() => undefined} onResume={() => undefined} pending={null} />,
    );
    expect(active).toContain('data-testid="v6-task-strip"');
    expect(active).toContain('data-testid="v6-task-phases"');
    expect(active).toContain('data-phase="develop"');
    expect(active).toContain('data-state="run"');
    expect(active).toContain('data-testid="v6-task-pause"');
    expect(active).toContain('data-testid="v6-task-elapsed"');

    const terminal = render(
      <TaskStrip detail={detail({ status: 'completed', phase: 'settle' })} pendingQuestions={0} onOpen={() => undefined} onPause={() => undefined} onResume={() => undefined} pending={null} />,
    );
    expect(terminal).not.toContain('v6-task-strip');
  });

  it('uses the Task phase as current and passes report verdicts into the flow', () => {
    const reviewFixture = detail({
      phase: 'review',
      members: [
        {
          sessionId: 's-develop', roleId: 'developer', phase: 'develop', label: '实现 Chat 流',
          expectedKind: 'code', currentInputId: null, activity: 'idle', lastInputStatus: 'completed',
        },
        {
          sessionId: 's-review', roleId: 'reviewer', phase: 'review', label: '审核 Chat 流',
          expectedKind: 'review', currentInputId: null, activity: 'idle', lastInputStatus: 'completed',
        },
      ],
      results: [{ resultId: 'r-review', sessionId: 's-review', kind: 'review', verdict: 'failed', summary: '未通过' }],
    });
    const strip = render(
      <TaskStrip detail={reviewFixture} pendingQuestions={0} onOpen={() => undefined} onPause={() => undefined} onResume={() => undefined} pending={null} />,
    );
    expect(strip).toContain('data-phase="review"');
    expect(strip).toContain('data-state="block"');
    expect(strip).not.toContain('data-phase="review" data-state="done"');

    const pending = render(
      <TaskStrip detail={reviewFixture} pendingQuestions={1} onOpen={() => undefined} onPause={() => undefined} onResume={() => undefined} pending={null} />,
    );
    expect(pending).toContain('data-phase="review" data-state="decide"');
    expect(pending).not.toContain('data-phase="develop" data-state="decide"');

    const live = render(<TaskLive detail={reviewFixture} pendingQuestions={1} onOpen={() => undefined} onOpenMember={() => undefined} />);
    expect(live).toContain('审核 Chat 流');
    expect(live).toContain('未通过');
    expect(live).toContain('1 个问题等你回答');
  });

  it('names pausing/cancelling and never offers pause while cancelling', () => {
    const pausing = render(
      <TaskStrip detail={detail({ status: 'pausing' })} pendingQuestions={0} onOpen={() => undefined} onPause={() => undefined} onResume={() => undefined} pending={null} />,
    );
    expect(pausing).toContain('暂停中');
    expect(pausing).not.toContain('主管正在推进');
    expect(pausing).not.toContain('1 名成员运行中');

    const cancelling = render(
      <TaskStrip detail={detail({ status: 'cancelling' })} pendingQuestions={0} onOpen={() => undefined} onPause={() => undefined} onResume={() => undefined} pending={null} />,
    );
    expect(cancelling).toContain('取消中');
    expect(cancelling).not.toContain('data-testid="v6-task-pause"');
    expect(cancelling).not.toContain('data-testid="v6-task-resume"');

    const cancelPending = render(
      <TaskStrip detail={detail()} pendingQuestions={0} onOpen={() => undefined} onPause={() => undefined} onResume={() => undefined} pending="cancel" />,
    );
    expect(cancelPending).toContain('取消中');
    expect(cancelPending).not.toContain('data-testid="v6-task-pause"');
    expect(cancelPending).not.toContain('主管正在推进');

    const live = render(<TaskLive detail={detail({ status: 'cancelling' })} pendingQuestions={0} onOpen={() => undefined} onOpenMember={() => undefined} />);
    expect(live).toContain('取消中');
  });

  it('puts the running member in the conversation and keeps a terminal summary after the Task ends', () => {
    const active = render(<TaskLive detail={detail()} pendingQuestions={0} onOpen={() => undefined} onOpenMember={() => undefined} />);
    expect(active).toContain('data-testid="v6-task-live"');
    expect(active).toContain('class="task-live running"');
    expect(active).toContain('data-testid="v6-task-live-members"');
    expect(active).toContain('data-testid="v6-task-member-row"');
    expect(active).toContain('实现 Chat 流');
    expect(active).toContain('运行中');
    expect(active).toContain('state-live');
    expect(active).toContain('data-testid="v6-task-elapsed"');

    const terminal = render(
      <TaskLive
        detail={detail({
          status: 'completed',
          phase: 'settle',
          members: [
            {
              sessionId: 's-develop',
              roleId: 'developer',
              phase: 'settle',
              label: '收口交付',
              expectedKind: 'settlement',
              currentInputId: null,
              activity: 'idle',
              lastInputStatus: 'completed',
              executionStartedAt: new Date(Date.now() - 60_000).toISOString(),
              executionEndedAt: new Date(Date.now() - 10_000).toISOString(),
            },
          ],
          results: [
            { resultId: 'r-review-old', sessionId: 's-develop', kind: 'review', verdict: 'failed', summary: '首轮审核未通过' },
            { resultId: 'r-review', sessionId: 's-develop', kind: 'review', verdict: 'passed', summary: '复审通过' },
            { resultId: 'r-test-old', sessionId: 's-develop', kind: 'test', verdict: 'failed', summary: '首轮测试未通过' },
            { resultId: 'r-test', sessionId: 's-develop', kind: 'test', verdict: 'passed', summary: '测试通过' },
            { resultId: 'r-settle', sessionId: 's-develop', kind: 'settlement', verdict: 'passed', summary: '已结算' },
          ],
        })}
        pendingQuestions={0}
        onOpen={() => undefined}
        onOpenMember={() => undefined}
      />,
    );
    expect(terminal).toContain('class="task-live ended"');
    expect(terminal).toContain('data-testid="v6-task-ended"');
    expect(terminal).toContain('Task 已完成');
    expect(terminal).toContain('右侧账本保留为记录');
    expect(terminal).toContain('审核通过');
    expect(terminal).toContain('测试通过');
    expect(terminal).not.toContain('data-testid="v6-task-pause"');
  });

  it('keeps a finished Task in the ledger with a clamped goal and no stale controls', () => {
    const ledger = render(
      <TaskLedger
        detail={detail({ status: 'completed', phase: 'settle' })}
        pendingQuestions={0}
        plan={null}
        report={null}
        onOpenMember={() => undefined}
        onLoadPlan={() => undefined}
        onLoadReport={() => undefined}
        onControl={() => undefined}
        controlBusy={null}
      />,
    );
    expect(ledger).toContain('data-testid="v6-task-ledger"');
    expect(ledger).toContain('data-testid="v6-task-status"');
    expect(ledger).toContain('已完成');
    expect(ledger).toContain('Task 已结束 · 账本保留为记录');
    expect(ledger).toContain('class="b6 ledger-goal"');
    expect(ledger).toContain('title="实现 Chat 流体验');
    expect(ledger).not.toContain('取消 Task');
  });
});


describe('worktree badge', () => {
  it('marks an independent worktree in the conversation header', () => {
    const active = render(
      <WorktreeBadge
        task={{ workspaceState: 'active', branchName: 'kaiming/t-abc', workspacePath: '/worktrees/t-abc' }}
      />,
    );
    expect(active).toContain('data-testid="chat-worktree"');
    expect(active).toContain('kaiming/t-abc');
    expect(active).toContain('独立 Worktree');

    const kept = render(
      <WorktreeBadge task={{ workspaceState: 'branch_kept', branchName: 'kaiming/t-kept' }} />,
    );
    expect(kept).toContain('kaiming/t-kept');
    expect(kept).toContain('保留');

    const main = render(
      <WorktreeBadge task={{ workspaceState: 'in_place', branchName: null }} />,
    );
    expect(main).not.toContain('data-testid="chat-worktree"');
  });
});
