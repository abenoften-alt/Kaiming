/** The state symbols the prototype uses. A planned step is not a state: it is derived later. */
export type StateKind = 'run' | 'decide' | 'done' | 'block' | 'idle' | 'paused' | 'wait';

/** One phase-round of a roster: a phase that reappears after another is a new round. */
export interface RosterGroup<T> {
  readonly phase: string;
  readonly round: number;
  readonly rows: readonly T[];
}

export function rosterGroupsOf<T extends { readonly phase: string }>(
  members: readonly T[],
  currentPhase: string,
): readonly RosterGroup<T>[] {
  const groups: RosterGroup<T>[] = [];
  const rounds = new Map<string, number>();
  let previous = '';
  for (const row of members) {
    if (row.phase !== previous) {
      rounds.set(row.phase, (rounds.get(row.phase) ?? 0) + 1);
      groups.push({ phase: row.phase, round: rounds.get(row.phase) ?? 1, rows: [row] });
      previous = row.phase;
    } else {
      const last = groups[groups.length - 1];
      if (last !== undefined) groups[groups.length - 1] = { ...last, rows: [...last.rows, row] };
    }
  }
  if (currentPhase !== '' && currentPhase !== previous) {
    groups.push({ phase: currentPhase, round: (rounds.get(currentPhase) ?? 0) + 1, rows: [] });
  }
  return groups;
}
