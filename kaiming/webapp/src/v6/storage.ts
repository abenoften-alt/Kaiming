export function readStored(key: string): string | null {
  try {
    return sessionStorage.getItem(key) ?? localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string, persistent = false): void {
  try {
    if (persistent) localStorage.setItem(key, value);
    else sessionStorage.setItem(key, value);
  } catch {
    // Storage may be unavailable in private mode; the UI still works for this visit.
  }
}

export function removeStored(key: string): void {
  try {
    sessionStorage.removeItem(key);
    localStorage.removeItem(key);
  } catch {
    // Ignore.
  }
}
