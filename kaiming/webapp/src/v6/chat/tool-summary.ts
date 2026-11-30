/** Human-readable one-line summary for a tool call, preferring meaningful arguments over raw JSON. */
export function describeToolCall(name: string, args: unknown): string {
  const record = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {};
  const value = (key: string): string => {
    const raw = record[key];
    if (typeof raw === 'string') return raw.trim();
    if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
    return '';
  };
  const parts: string[] = [];
  switch (name) {
    case 'read':
    case 'project.files.read':
    case 'project.files.list':
      if (value('path') !== '') parts.push(value('path'));
      if (value('taskId') !== '') parts.push(value('taskId'));
      break;
    case 'bash':
      if (value('command') !== '') parts.push(value('command'));
      break;
    case 'inspect':
      if (value('op') !== '') parts.push(value('op'));
      if (value('path') !== '') parts.push(value('path'));
      if (value('rev') !== '') parts.push(value('rev'));
      if (value('limit') !== '') parts.push(`limit ${value('limit')}`);
      break;
    case 'task':
      if (value('op') !== '') parts.push(value('op'));
      if (value('taskId') !== '') parts.push(value('taskId'));
      if (value('phase') !== '') parts.push(value('phase'));
      break;
    case 'backlog':
      if (value('op') !== '') parts.push(value('op'));
      if (value('id') !== '') parts.push(value('id'));
      break;
    case 'browser':
      if (value('action') !== '') parts.push(value('action'));
      if (value('url') !== '') parts.push(value('url'));
      if (value('ref') !== '') parts.push(value('ref'));
      break;
    case 'web_search':
      if (value('query') !== '') parts.push(value('query'));
      break;
    case 'web_fetch':
      if (value('url') !== '') parts.push(value('url'));
      break;
    case 'project.worktrees':
      if (value('projectId') !== '') parts.push(value('projectId'));
      break;
    default:
      for (const [key, raw] of Object.entries(record)) {
        if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') parts.push(`${key} ${String(raw)}`);
        else if (Array.isArray(raw) && raw.length > 0) parts.push(`${key} ${raw.length}`);
        if (parts.length >= 2) break;
      }
  }
  if (parts.length === 0) return JSON.stringify(record);
  return parts.join(' · ');
}
