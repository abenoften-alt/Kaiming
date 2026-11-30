const PHASE: Record<string, string> = {
  clarify: '澄清',
  analyze: '分析',
  design: '设计',
  plan: '计划',
  develop: '开发',
  review: '审核',
  test: '测试',
  settle: '结算',
};

const STATUS: Record<string, string> = {
  active: '进行中',
  waiting: '等你回答',
  pausing: '暂停中',
  paused: '已暂停',
  cancelling: '取消中',
  completed: '已完成',
  cancelled: '已取消',
  failed: '失败',
};

export function phaseLabel(phase: string): string {
  return PHASE[phase] ?? phase;
}

export function taskStatusLabel(status: string): string {
  return STATUS[status] ?? status;
}

export function sessionStatusLine(task: { readonly taskId: string; readonly phase: string; readonly status: string } | null, channel: string | null): string {
  if (task !== null) return `${task.taskId} ${phaseLabel(task.phase)} · ${taskStatusLabel(task.status)}`;
  if (channel === 'mcp') return '外部接入';
  return '讨论';
}
