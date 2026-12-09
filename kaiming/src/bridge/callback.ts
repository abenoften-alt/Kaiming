/** Short callback-data codecs: Telegram limits `callback_data` to 64 bytes. */
export function answerData(interactionId: string, index: number): string {
  return `a:${interactionId}:${String(index)}`;
}

export function projectData(projectId: string): string {
  return `p:${projectId}`;
}

export function parseAnswerData(value: string): { readonly interactionId: string; readonly index: number } | null {
  const match = /^a:([^:]+):(\d+)$/.exec(value);
  if (match?.[1] === undefined || match[2] === undefined) return null;
  const index = Number(match[2]);
  if (!Number.isSafeInteger(index) || index < 0) return null;
  return { interactionId: match[1], index };
}

export function parseProjectData(value: string): string | null {
  return value.startsWith('p:') && value.length > 2 ? value.slice(2) : null;
}

export function truncate(value: string, limit: number): string {
  if (limit <= 0) return '';
  if (value.length <= limit) return value;
  let end = limit - 1;
  if (end > 0 && /[\uD800-\uDBFF]/.test(value.charAt(end - 1))) end -= 1;
  return `${value.slice(0, end)}…`;
}
