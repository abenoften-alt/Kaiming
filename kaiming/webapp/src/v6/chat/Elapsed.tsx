import { useEffect, useState, type JSX } from 'react';
import { formatDuration } from './transcript';

export interface ElapsedProps {
  /** Missing means the work never started, so there is no duration to show. */
  readonly startedAt?: string | null | undefined;
  /** Null while running; a timestamp freezes the number. */
  readonly endedAt?: string | null | undefined;
  readonly className?: string | undefined;
  readonly testId?: string | undefined;
}

function timestamp(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * One duration, ticking only while the work is actually running. Keeping the ticker inside the
 * number means a live Task does not re-render its member list or Plan every second.
 */
export function Elapsed({ startedAt, endedAt, className, testId }: ElapsedProps): JSX.Element | null {
  const start = timestamp(startedAt);
  const end = timestamp(endedAt);
  const running = start !== null && end === null;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [running]);

  if (start === null) return null;
  return (
    <span className={className ?? 'mono f3'} data-testid={testId}>
      {formatDuration(Math.max(0, (end ?? now) - start))}
    </span>
  );
}
